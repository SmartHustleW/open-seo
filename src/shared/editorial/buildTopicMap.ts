import { sort } from "remeda";
import { safeHttpUrl } from "@/shared/safe-url";
import type { researchOpportunities } from "@/server/features/gsc/opportunityResearch";
type OpportunityRow = ReturnType<typeof researchOpportunities>[number];

type Query = Pick<
  OpportunityRow,
  | "topic"
  | "query"
  | "page"
  | "impressions"
  | "priority"
  | "clicks"
  | "position"
  | "peerCtr"
  | "lowCtr"
> &
  Partial<Pick<OpportunityRow, "overlap">>;

type Page = {
  url: string;
  statusCode: number | null;
  fetchClass: string;
  isIndexable: boolean;
  title: string | null;
  metaDescription: string | null;
};

// Use the same vocabulary for the attribute in a query and evidence in the
// audit. More specific tasks take precedence over generic question words.
const attributes = [
  [
    "Pricing",
    /\b(pricing|prices?|fees?|costs?|how much)\b|价格|多少钱|费用|手续费/i,
  ],
  [
    "Comparison",
    /\b(best|compare|comparison|versus|vs|reviews?|alternatives?)\b|对比|比较|最佳|推荐|测评/i,
  ],
  ["Download", /\b(download|install)\b|下载|安装/i],
  ["Account access", /\b(log ?in|sign in)\b|登录|登陆/i],
  ["Purchase", /\b(buy|order|shop|purchase)\b|购买|下单/i],
  [
    "Instructions",
    /\b(how to|how do i|guide|tutorial|steps)\b|教程|指南|如何|怎么/i,
  ],
  [
    "Definition",
    /\b(what is|what are|definition|meaning|explained)\b|什么是|是什么|含义/i,
  ],
] as const;

export function queryAttribute(query: string) {
  return attributes.find(([, pattern]) =>
    pattern.test(query.normalize("NFKC")),
  );
}

export function subject(query: string) {
  const text = query.normalize("NFKC");
  const entity = text
    .replace(
      /^(?:how to |how do i |what (?:is|are) |best |compare |buy |download |如何|怎么|什么是|最佳|购买|下载)+/i,
      "",
    )
    .replace(
      /(?: (?:guide|tutorial|pricing|reviews?|download|login|sign in)|教程|指南|价格|对比|下载|登录|是什么)$/i,
      "",
    )
    .replace(/^(a|an|the) /i, "")
    .trim();
  return entity || text;
}

function pageKey(url: string) {
  if (!safeHttpUrl(url)) return null;
  const parsed = new URL(url);
  parsed.hash = "";
  return parsed.href;
}

function eligible(page: Page) {
  return (
    page.fetchClass === "ok" && page.statusCode === 200 && page.isIndexable
  );
}

function words(text: string) {
  return (
    text
      .normalize("NFKC")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  );
}

function indexPage(page: Page) {
  const text = [page.title, page.metaDescription]
    .filter(Boolean)
    .join(" ")
    .normalize("NFKC")
    .trim();
  return {
    page,
    text,
    tokens: new Set(words(text)),
    origin: new URL(page.url).origin,
  };
}

type Indexed = ReturnType<typeof indexPage>;

function assess(query: Query, inventory: Map<string, Indexed>) {
  const key = pageKey(query.page);
  const audited = key ? inventory.get(key) : undefined;
  const attribute = queryAttribute(query.query);
  const terms = words(subject(query.query)).filter(
    (word) => !["the", "for", "of", "to", "a", "in"].includes(word),
  );
  function matches(candidate: Indexed) {
    const relevant =
      terms.length > 0 &&
      terms.every((word) =>
        /\p{Script=Han}/u.test(word)
          ? candidate.text.toLowerCase().includes(word)
          : candidate.tokens.has(word),
      );
    return relevant && (!attribute || attribute[1].test(candidate.text));
  }

  function evidence() {
    if (!audited)
      return { status: "Unverified", action: "Check this URL in Site Audit." };
    if (!eligible(audited.page))
      return {
        status: "Technical check",
        action: "Check the response, redirects and indexing rules first.",
      };
    if (!audited.text)
      return {
        status: "Unverified",
        action:
          "Inspect the page directly. No title or description was recorded.",
      };
    if (matches(audited))
      return {
        status: "Metadata match",
        action: "Confirm the page answers the query in full.",
      };
    for (const other of inventory.values()) {
      if (
        other.origin === audited.origin &&
        eligible(other.page) &&
        matches(other)
      ) {
        return {
          status: "Other match",
          action:
            "Compare this page with the matching URL before adding content.",
          alternative: other.page.url,
        };
      }
    }
    return {
      status: "Possible gap",
      action:
        "Read the page. Add a section for this query if the answer is missing.",
    };
  }
  return {
    ...query,
    key,
    attribute: attribute?.[0] ?? "Overview",
    title: audited?.page.title ?? null,
    ...evidence(),
  };
}

type Branch = ReturnType<typeof assess>;

// Prefer an audited, indexable URL. Among equal candidates prefer the one
// serving the most queries, then the largest observed demand.
function choosePillar(branches: Branch[], inventory: Map<string, Indexed>) {
  const pages = new Map<
    string,
    { url: string; checked: boolean; count: number; impressions: number }
  >();
  for (const branch of branches) {
    if (!branch.key || branch.status === "Technical check") continue;
    const page = pages.get(branch.key) ?? {
      url: branch.key,
      checked: inventory.has(branch.key),
      count: 0,
      impressions: 0,
    };
    page.count++;
    page.impressions += branch.impressions;
    pages.set(branch.key, page);
  }
  return (
    sort(
      Array.from(pages.values()),
      (a, b) =>
        Number(b.checked) - Number(a.checked) ||
        b.count - a.count ||
        b.impressions - a.impressions ||
        a.url.localeCompare(b.url),
    )[0]?.url ?? null
  );
}

export function buildTopicMap(rows: Query[], pages: Page[]) {
  const inventory = new Map<string, Indexed>();
  for (const page of pages) {
    const key = pageKey(page.url);
    if (key) inventory.set(key, indexPage(page));
  }
  const topics = new Map<string, Branch[]>();
  for (const row of rows) {
    const branch = assess(row, inventory);
    // Domain properties can span multiple sites. Never propose a cross-site link.
    const origin = branch.key ? new URL(branch.key).origin : "";
    const id = JSON.stringify([origin, row.topic]);
    const group = topics.get(id) ?? [];
    group.push(branch);
    topics.set(id, group);
  }

  const groups = Array.from(topics, ([id, group]) => {
    const branches = sort(
      group,
      (a, b) => b.priority - a.priority || b.impressions - a.impressions,
    );
    const pillar = choosePillar(branches, inventory);
    const links = new Map<string, string>();
    for (const branch of branches) {
      if (
        pillar &&
        branch.key &&
        branch.key !== pillar &&
        branch.status !== "Technical check" &&
        !links.has(branch.key)
      ) {
        links.set(branch.key, branch.query);
      }
    }
    return {
      id,
      entity: subject(branches[0].topic),
      pillar,
      branches,
      links,
      priority: branches[0].priority,
      impressions: branches.reduce((total, row) => total + row.impressions, 0),
      gaps: branches.filter((row) => row.status === "Possible gap").length,
    };
  });
  return sort(
    groups,
    (a, b) => b.priority - a.priority || b.impressions - a.impressions,
  );
}
