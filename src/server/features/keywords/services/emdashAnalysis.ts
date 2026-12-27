import { sortBy } from "remeda";
import { normalizeKeyword } from "@/shared/keyword-text";
import { subject } from "@/shared/editorial/queryAttributes";
import type { GscSearchAnalyticsRow } from "@/server/lib/gscClient";
import type { IndexedArticle } from "./emdashRead";

type Saved = { keyword: string; volume: number | null };
type Signals = {
  current: GscSearchAnalyticsRow[];
  previous: GscSearchAnalyticsRow[];
  pairs: GscSearchAnalyticsRow[];
};
function norm(text: string) {
  return normalizeKeyword(text)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
function contains(text: string, term: string) {
  if (!term) return false;
  return /\p{Script=Han}/u.test(term)
    ? text.includes(term)
    : text.includes(" " + term + " ");
}
type Traffic = { clicks: number; impressions: number } | null;
export function trafficFlags({
  prior,
  recent,
}: {
  prior: Traffic;
  recent: Traffic;
}) {
  const decline = !!(
    prior &&
    recent &&
    prior.clicks >= 20 &&
    recent.clicks <= prior.clicks * 0.8
  );
  const low = !!(
    recent &&
    recent.impressions >= 100 &&
    recent.clicks / recent.impressions < 0.01
  );
  return { decline, low };
}
function metrics(rows: GscSearchAnalyticsRow[]) {
  return new Map(
    rows.flatMap((r) => {
      const key = r.keys?.[0];
      return key
        ? [
            [
              key,
              {
                clicks: r.clicks,
                impressions: r.impressions,
                position: r.position ?? null,
              },
            ] as const,
          ]
        : [];
    }),
  );
}
function querySignals(rows: GscSearchAnalyticsRow[], mapped: Set<string>) {
  const groups = new Map<string, Map<string, number>>();
  const byPage = new Map<string, { query: string; impressions: number }[]>();
  for (const row of rows) {
    const [phrase, url] = row.keys ?? [];
    if (!phrase || !mapped.has(url) || row.impressions <= 0) continue;
    const query = normalizeKeyword(phrase);
    if (!query || query.length > 256) continue;
    const matches = groups.get(query) ?? new Map<string, number>();
    matches.set(url, (matches.get(url) ?? 0) + row.impressions);
    groups.set(query, matches);
  }
  const conflicts = [];
  const counts = new Map<string, number>();
  for (const [query, pages] of groups) {
    const matches = [];
    for (const [url, impressions] of pages) {
      const list = byPage.get(url) ?? [];
      list.push({ query, impressions });
      byPage.set(url, list);
      if (impressions >= 10) matches.push({ url, impressions });
    }
    if (matches.length < 2) continue;
    const ranked = sortBy(matches, [(m) => m.impressions, "desc"]);
    for (const m of matches) counts.set(m.url, (counts.get(m.url) ?? 0) + 1);
    conflicts.push({
      query,
      pages: ranked,
      impressions: matches.reduce((sum, m) => sum + m.impressions, 0),
    });
  }
  return {
    byPage,
    counts,
    conflicts: sortBy(conflicts, [(c) => c.impressions, "desc"]),
  };
}
function linkSuggestions(articles: IndexedArticle[], texts: string[]) {
  const links = [];
  const targets = articles.map((target) => ({
    target,
    label: norm(target.title),
  }));
  for (const [i, source] of articles.entries()) {
    if (!source.url || source.partial) continue;
    const origin = new URL(source.url).origin;
    const existing = new Set(source.links);
    let count = 0;
    for (const { target, label } of targets) {
      if (!target.url || target === source || target.locale !== source.locale)
        continue;
      if (
        !target.url.startsWith(origin + "/") ||
        existing.has(target.url.replace(/\/$/, ""))
      )
        continue;

      if (
        label.length < (/\p{Script=Han}/u.test(label) ? 3 : 5) ||
        !contains(texts[i], label)
      )
        continue;
      links.push({ from: source.url, to: target.url, anchor: target.title });
      if (++count >= 3) break;
    }
  }
  return links;
}

export function analyzeEmdash(
  articles: IndexedArticle[],
  saved: Saved[],
  signals: Signals,
  today: string,
) {
  const current = metrics(signals.current),
    previous = metrics(signals.previous);
  const mapped = new Set(articles.flatMap((a) => (a.url ? [a.url] : [])));
  const { byPage, counts, conflicts } = querySignals(signals.pairs, mapped);
  const terms = [
    ...new Map(saved.map((s) => [norm(s.keyword), s])).entries(),
  ].filter(([key]) => key);
  const covered = new Set<string>();
  const body = articles.map((a) => " " + norm(a.body) + " ");
  const entities = new Map<string, { label: string; pages: number }>();
  const pages = articles.map((a, i) => {
    const main = " " + norm(a.title + " " + a.headings.join(" ")) + " ";
    const hits = terms.flatMap(([word, term]) => {
      if (!contains(main, word) && !contains(body[i], word)) return [];
      covered.add(word);
      return [term.keyword];
    });
    const url = a.url ?? "";
    const recent = current.get(url) ?? null,
      prior = previous.get(url) ?? null;
    const overlap = counts.get(url) ?? 0;
    const queries = sortBy(byPage.get(url) ?? [], [
      (r) => r.impressions,
      "desc",
    ]).slice(0, 5);
    const labels = new Map<string, string>();
    for (const phrase of [
      ...hits,
      ...queries.map((q) => q.query),
      a.title,
      ...a.headings.slice(0, 4),
    ]) {
      const label = subject(phrase);
      const key = norm(label);
      if (key.length < 2 || key.length > 90 || labels.has(key)) continue;
      const entity = entities.get(key) ?? { label, pages: 0 };
      labels.set(key, entity.label);
      entity.pages++;
      entities.set(key, entity);
      if (labels.size >= 10) break;
    }
    const age = a.updatedAt
      ? Math.floor((Date.parse(today) - Date.parse(a.updatedAt)) / 86400000)
      : null;
    const { decline, low } = trafficFlags({ prior, recent });
    const stale = age !== null && age >= 365;
    const reasons = [
      ...(decline ? ["Clicks down ≥20%"] : []),
      ...(overlap ? ["Shared queries · " + overlap] : []),
      ...(low ? ["CTR below 1%"] : []),
      ...(stale ? ["Review accuracy · " + age + " days"] : []),
    ];
    const priority =
      (decline ? 40 : 0) +
      (overlap ? 30 : 0) +
      (low ? 20 : 0) +
      (stale ? 10 : 0);
    const action = decline
      ? "Compare lost queries and refresh dated sections."
      : overlap
        ? "Compare search intent before consolidating pages."
        : low
          ? "Check the search snippet against the top queries."
          : stale
            ? "Recheck examples, dates and supporting sources."
            : "Monitor this page.";
    return {
      id: a.id,
      title: a.title,
      url: a.url,
      locale: a.locale,
      updatedAt: a.updatedAt,
      partial: a.partial,
      pending: a.pending,
      headings: a.headings.slice(0, 6),
      entities: [...labels.values()],
      queries,
      prior,
      recent,
      reasons,
      priority,
      action,
    };
  });
  const gaps = sortBy(
    terms
      .filter(([key]) => articles.length > 0 && !covered.has(key))
      .map(([, term]) => term),
    [(term) => term.volume ?? -1, "desc"],
  );
  const candidates = sortBy(
    [...entities.values()].filter((e) => e.pages > 1),
    [(e) => e.pages, "desc"],
    (e) => e.label,
  );
  return {
    pages: sortBy(
      pages,
      [(p) => p.priority, "desc"],
      [(p) => p.recent?.impressions ?? 0, "desc"],
      (p) => p.title,
    ),
    conflicts,
    entities: candidates,
    links: linkSuggestions(articles, body),
    gaps,
  };
}
