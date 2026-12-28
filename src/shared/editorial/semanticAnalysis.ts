import { sort } from "remeda";
import { queryAttribute, subject, type buildTopicMap } from "./buildTopicMap";
import { hybridIndex, tokens, type TermCache } from "./hybridSearch";
import { cleanPage, type Source } from "./semanticSource";

type Topic = ReturnType<typeof buildTopicMap>[number];
type Overlap = { page: string; position: number; impressions: number };
type Branch = Topic["branches"][number];
type Signal = {
  url: string;
  source: "Metadata" | "Passage" | "Audit passage";
  text: string;
};
type Edge = { from: string; relation: string; to: string };
type Node = { id: string; kind: string; label: string };

function includesTerms(text: string, terms: string[]) {
  const parts = new Set(tokens(text));
  return terms.length > 0 && terms.every((t) => parts.has(t));
}

function evidence(
  doc: Source | undefined,
  terms: string[],
  attribute: ReturnType<typeof queryAttribute>,
): Signal | null {
  if (!doc) return null;
  const matches = (text: string) =>
    includesTerms(text, terms) &&
    (!attribute || attribute[1].test(text.normalize("NFKC")));
  const metadata = [doc.title, doc.description].join(" ").trim();
  if (matches(metadata))
    return { url: doc.url, source: "Metadata", text: metadata };
  const passage = doc.passages.find(matches);
  return passage
    ? {
        url: doc.url,
        source: doc.snapshot && !doc.manualText ? "Audit passage" : "Passage",
        text: passage,
      }
    : null;
}

function originOf(topic: Topic) {
  const url = topic.branches[0].key;
  return url ? new URL(url).origin : null;
}

export function semanticCorpus(
  origin: string | null,
  topics: Topic[],
  inventory: Map<string, Source>,
  cache?: TermCache,
) {
  const pages = Array.from(inventory.values()).filter(
    (d) => new URL(d.url).origin === origin,
  );
  const docs = new Map(pages.map((page) => [page.url, page]));
  const same = topics.filter((t) => origin && originOf(t) === origin);
  const total = same.reduce((sum, t) => sum + t.impressions, 0);
  const titleSets = pages.map((p) => new Set(tokens(p.title)));
  const entities = sort(
    same.map((t) => {
      const terms = tokens(t.entity);
      const titles = titleSets.filter(
        (set) => terms.length && terms.every((term) => set.has(term)),
      ).length;
      const demand = total ? t.impressions / total : 0;
      const salience = pages.length
        ? Math.round(100 * (0.7 * demand + (0.3 * titles) / pages.length))
        : null;
      return { id: t.id, name: t.entity, titles, demand, salience };
    }),
    (a, b) => (b.salience ?? 0) - (a.salience ?? 0) || b.demand - a.demand,
  );
  return { origin, docs, entities, search: hybridIndex(pages, cache) };
}

type Corpus = ReturnType<typeof semanticCorpus>;
function comparePages(
  branch: Branch,
  primary: string | null,
  overlap: Overlap | undefined,
  corpus: Corpus,
  property: string,
) {
  const other = cleanPage(overlap?.page, property);
  if (
    !overlap ||
    !other ||
    !primary ||
    primary === other ||
    new URL(other).origin !== corpus.origin
  )
    return null;
  const terms = tokens(subject(branch.query));
  const attribute = queryAttribute(branch.query);
  const a = corpus.docs.get(primary);
  const b = corpus.docs.get(other);
  const risk =
    !a || !b
      ? "Audit needed"
      : evidence(a, terms, attribute) && evidence(b, terms, attribute)
        ? "Shared intent"
        : "Compare intent";
  return {
    url: other,
    position: overlap.position,
    impressions: overlap.impressions,
    risk,
  };
}

function assess(
  branch: Branch,
  overlap: Overlap | undefined,
  corpus: Corpus,
  property: string,
) {
  const url = cleanPage(branch.key, property);
  const primary = url ? corpus.docs.get(url) : undefined;
  const terms = tokens(subject(branch.query));
  const attribute = queryAttribute(branch.query);
  let signal = evidence(primary, terms, attribute);
  if (primary && !signal && terms.length) {
    const hits = corpus.search(branch.query);
    for (const hit of hits) {
      if (
        hit.page.url === url ||
        !terms.every((term) => hit.matched.includes(term))
      )
        continue;
      signal = evidence(corpus.docs.get(hit.page.url), terms, attribute);
      if (signal) break;
    }
  }
  const status =
    !primary || !terms.length
      ? "Unverified"
      : !signal
        ? "Possible gap"
        : signal.url === url
          ? "On page"
          : "Elsewhere";
  const competing = comparePages(branch, url, overlap, corpus, property);
  return {
    query: branch.query,
    url,
    attribute: branch.attribute,
    impressions: branch.impressions,
    position: branch.position,
    status,
    signal,
    competing,
    changed: primary?.snapshot?.changed ?? null,
    truncated: !!primary?.snapshot?.truncated && !primary.manualText,
  };
}
type Finding = ReturnType<typeof assess>;

function linksFor(pillar: string | null, findings: Finding[], corpus: Corpus) {
  const from = pillar ? corpus.docs.get(pillar) : undefined;
  if (!from) return [];
  const seen = new Set([from.url]);
  const links = [];
  for (const row of findings) {
    const to = row.signal?.url;
    if (
      row.status === "Unverified" ||
      !to ||
      seen.has(to) ||
      from.links?.has(to) ||
      row.competing?.risk === "Shared intent"
    )
      continue;
    seen.add(to);
    links.push({
      from: from.url,
      to,
      anchor: row.query,
      checked: !!from.links && !from.partialLinks,
    });
  }
  return links;
}

function graphFor(
  topic: Topic,
  findings: Finding[],
  links: ReturnType<typeof linksFor>,
) {
  const nodes = new Map<string, Node>();
  const edges: Edge[] = [];
  function node(kind: string, label: string) {
    const id = kind + "|" + label;
    nodes.set(id, { id, kind, label });
    return id;
  }
  function connect(from: string, relation: string, to: string) {
    edges.push({ from, relation, to });
  }
  const root = node("entity", topic.entity);
  for (const row of findings) {
    const query = node("query", row.query);
    connect(root, "searched as", query);
    connect(query, "asks about", node("attribute", row.attribute));
    if (row.url) connect(query, "ranks", node("page", row.url));
    if (row.signal) connect(query, "text match", node("page", row.signal.url));
    if (row.competing)
      connect(query, "also ranks", node("page", row.competing.url));
  }
  for (const link of links)
    connect(node("page", link.from), "suggested link", node("page", link.to));
  return { nodes: Array.from(nodes.values()), edges };
}

export function analyzeTopic(topic: Topic, corpus: Corpus, property: string) {
  const findings = topic.branches.map((branch) =>
    assess(branch, branch.overlap ?? undefined, corpus, property),
  );
  const verified = findings.filter((row) => row.status !== "Unverified");
  const inspected = verified.reduce((n, row) => n + row.impressions, 0);
  const covered = verified.reduce(
    (n, row) => n + (row.signal ? row.impressions : 0),
    0,
  );
  const links = linksFor(cleanPage(topic.pillar, property), findings, corpus);
  return {
    topicId: topic.id,
    entity: corpus.entities.find((e) => e.id === topic.id),
    coverage: inspected ? Math.round((100 * covered) / inspected) : null,
    inspected,
    covered,
    total: topic.impressions,
    findings,
    links,
    graph: graphFor(topic, findings, links),
  };
}

export type Analysis = ReturnType<typeof analyzeTopic>;
export { originOf };
