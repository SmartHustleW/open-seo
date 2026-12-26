import { sortBy } from "remeda";
import { safeHttpUrl } from "@/shared/safe-url";
import {
  inferIntent,
  topicFor,
  topicSeed,
  type Topic,
} from "@/shared/queryTopics";
import { intentSchema, type TopicGroups } from "@/shared/topic-groups";
import type { Opportunity } from "./scoring";

type Input = Pick<
  Opportunity,
  | "keyword"
  | "action"
  | "score"
  | "gsc"
  | "saved"
  | "cacheFresh"
  | "trendFresh"
  | "trends"
>;
function canonicalPage(value?: string) {
  const url = safeHttpUrl(value);
  if (!url) return null;
  const parsed = new URL(url);
  parsed.hash = "";
  return parsed.href;
}

function describe(row: Input) {
  const stored = intentSchema.safeParse(
    row.cacheFresh ? row.saved?.intent : null,
  );
  const known = stored.success && stored.data !== "unknown";
  const intent = known ? stored.data : inferIntent(row.keyword.toLowerCase());
  return {
    keyword: row.keyword,
    intent,
    source: known ? "saved" : "wording",
    score: row.score,
    action: row.action,
    prepare: row.trendFresh ? (row.trends?.seasonal?.prepare ?? null) : null,
  };
}
type Term = ReturnType<typeof describe>;
function subjectKey(keyword: string) {
  const words = topicSeed(keyword, "").tokens;
  return words.size ? JSON.stringify([...words]) : keyword;
}

// A URL is an indivisible editorial task. Attach unranked variants to an
// existing page only if their subject and intent identify a unique match.
export function candidatePages(rows: Input[]) {
  const held: string[] = [];
  const pages = new Map<string, { url: string | null; terms: Term[] }>();
  const observed = new Map<string, Set<string>>();
  const drafts: Term[] = [];
  const key = (term: Term) =>
    JSON.stringify([subjectKey(term.keyword), term.intent]);
  for (const row of rows) {
    const url = canonicalPage(row.gsc?.page);
    if (row.score === null || row.action === "verify" || (row.gsc && !url)) {
      held.push(row.keyword);
      continue;
    }
    const term = describe(row);
    if (!url) {
      drafts.push(term);
      continue;
    }
    const page = pages.get(url) ?? { url, terms: [] };
    page.terms.push(term);
    pages.set(url, page);
    const matches = observed.get(key(term)) ?? new Set<string>();
    matches.add(url);
    observed.set(key(term), matches);
  }
  for (const term of drafts) {
    const group = key(term);
    const matches = observed.get(group);
    const id = matches?.size === 1 ? [...matches][0] : group;
    const page = pages.get(id) ?? { url: null, terms: [] };
    page.terms.push(term);
    pages.set(id, page);
  }
  const candidates = [...pages.values()].map(({ url, terms }) => {
    const ranked = sortBy(
      terms,
      [(t) => t.score ?? 0, "desc"],
      (t) => t.keyword,
    );
    const primary = ranked[0];
    const seasonal = ranked.find((t) => t.action === "plan");
    const action: Opportunity["action"] = seasonal
      ? "plan"
      : url
        ? ranked.some((t) => t.action === "refresh")
          ? "refresh"
          : "monitor"
        : "create";
    return {
      url,
      terms: ranked,
      keyword: primary.keyword,
      score: primary.score ?? 0,
      action,
      prepare: seasonal?.prepare ?? null,
    };
  });
  return {
    held,
    pages: sortBy(candidates, [(p) => p.score, "desc"], (p) => p.keyword),
  };
}
type Candidates = ReturnType<typeof candidatePages>;
type Page = Candidates["pages"][number];

// Compare against the anchor, not every member. Longer queries cannot
// connect two subjects by a chain of progressively weaker similarities.
function localGroups(pages: Page[]): TopicGroups {
  const seeds: Topic[] = [];
  const labels = new Map<string, string>();
  const groups = new Map<string, TopicGroups[number]>();
  const order = sortBy(
    pages.map((page, id) => ({ page, id })),
    ({ page }) => topicSeed(page.keyword, "").tokens.size,
    ({ page }) => page.keyword.length,
  );
  for (const { page, id } of order) {
    const key = subjectKey(page.keyword);
    const label =
      labels.get(key) ?? topicFor(seeds, page.keyword, page.url ?? "");
    labels.set(key, label);
    const group = groups.get(label) ?? { pages: [] };
    group.pages.push({ id, intent: page.terms[0].intent });
    groups.set(label, group);
  }
  return [...groups.values()];
}

type Member = TopicGroups[number]["pages"][number];
// Keep each cluster within a single site, including for a GSC domain
// property which can contain several subdomains. No URL is invented.
function byOrigin(group: Member[], pages: Page[]) {
  const buckets = new Map<string, Member[]>();
  const existing = group.map((m) => pages[m.id].url).find(Boolean);
  const fallback = existing ? new URL(existing).origin : "";
  for (const member of group) {
    const url = pages[member.id].url;
    const origin = url ? new URL(url).origin : fallback;
    const bucket = buckets.get(origin) ?? [];
    bucket.push(member);
    buckets.set(origin, bucket);
  }
  return [...buckets.values()];
}
function cluster(members: Member[], pages: Page[], ai: boolean) {
  const nodes = members.map(({ id, intent }) => {
    const page = pages[id];
    const main = page.terms[0];
    const useModel = ai && main.source !== "saved" && intent !== "unknown";
    return {
      ...page,
      id,
      intent: useModel ? intent : main.intent,
      source: useModel ? "AI" : main.source,
    };
  });
  const pillar = nodes.find((page) => page.url) ?? nodes[0];
  const supports = sortBy(
    nodes.filter((p) => p !== pillar),
    [(p) => Number(p.action === "plan"), "desc"],
    [(p) => p.score, "desc"],
  );
  const links = supports.flatMap((page) => [
    { from: pillar.id, to: page.id, anchor: page.keyword },
    { from: page.id, to: pillar.id, anchor: pillar.keyword },
  ]);
  return {
    pillar,
    supports,
    links,
    priority: Math.max(...nodes.map((p) => p.score)),
    seasonal: nodes.some((p) => p.action === "plan"),
  };
}

export function buildPlan(
  candidates: Candidates,
  start: string,
  weekly: number,
  semantic?: TopicGroups,
) {
  const { pages, held } = candidates;
  const groups = semantic ?? localGroups(pages);
  const topics = sortBy(
    groups.flatMap((group) =>
      byOrigin(group.pages, pages).map((members) =>
        cluster(members, pages, !!semantic),
      ),
    ),
    [(t) => Number(t.seasonal), "desc"],
    [(t) => t.priority, "desc"],
    (t) => t.pillar.keyword,
  );
  const tasks = topics.flatMap(({ pillar, supports }) =>
    [pillar, ...supports].filter((page) => page.action !== "monitor"),
  );
  const calendar = tasks.map((page, i) => {
    const week = Math.floor(i / weekly) + 1;
    const date = new Date(start);
    date.setUTCDate(date.getUTCDate() + 7 * (week - 1));
    return {
      week,
      weekOf: date.toISOString().slice(0, 10),
      id: page.id,
      keyword: page.keyword,
      action: page.action,
      url: page.url,
      prepare: page.prepare,
    };
  });
  return {
    method: semantic ? "AI" : "local",
    start,
    weekly,
    topics,
    calendar,
    held,
  };
}
