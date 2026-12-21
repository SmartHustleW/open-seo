import { sort } from "remeda";
import { normalizeKeyword } from "@/shared/keyword-text";
import { topicFor, topicSeed, type Topic } from "@/shared/queryTopics";
import { safeHostname } from "@/shared/safe-url";
import type { getDomainKeywordsPage } from "@/serverFunctions/domain";
import type { researchOpportunities } from "@/server/features/gsc/opportunityResearch";
type OpportunityRow = ReturnType<typeof researchOpportunities>[number];

type Sample = Awaited<ReturnType<typeof getDomainKeywordsPage>>;
type Ranking = Pick<
  Sample["keywords"][number],
  "keyword" | "url" | "position" | "searchVolume" | "keywordDifficulty"
>;
type Domain = { domain: string; keywords: Ranking[] };
type Observation = Pick<OpportunityRow, "query" | "topic" | "page">;

function indexSample(sample: Domain) {
  const index = new Map<string, Ranking>();
  for (const row of sample.keywords) {
    const key = normalizeKeyword(row.keyword);
    if (!key) continue;
    const position =
      row.position != null && row.position > 0 ? row.position : null;
    const previous = index.get(key);
    if (previous && (previous.position ?? Infinity) <= (position ?? Infinity))
      continue;
    index.set(key, {
      ...row,
      position,
      url: safeHostname(row.url) === sample.domain ? row.url : null,
    });
  }
  return index;
}

function classify(
  mine: Ranking | undefined,
  rival: Ranking | undefined,
  seen: boolean,
  hasBaseline: boolean,
) {
  if (!rival) return "Own sample only";
  if (rival.position == null) return "Rank unknown";
  if (mine?.position != null) {
    return rival.position < mine.position ? "Behind" : "Ahead or tied";
  }
  if (seen) return "Seen in GSC";
  if (mine || !hasBaseline) return "Rank unknown";
  return "Check coverage";
}

// A GSC observation is positive evidence only. Never subtract a filtered GSC
// list from a domain sample, or compare its average position to a snapshot.
export function compareDomains(
  own: Domain,
  competitor: Domain,
  rows: Observation[],
) {
  const mine = indexSample(own);
  const rival = indexSample(competitor);
  const hasBaseline = Array.from(mine.values()).some(
    (row) => row.position != null,
  );
  const observed = new Map<string, Observation>();
  const seeds: Topic[] = [];
  const mapped = new Set<string>();
  for (const row of rows) {
    if (safeHostname(row.page) !== own.domain) continue;
    observed.set(normalizeKeyword(row.query), row);
    if (!mapped.has(row.topic)) {
      mapped.add(row.topic);
      // Preserve even closely related GSC leaders as separate existing topics.
      seeds.push(topicSeed(row.topic, row.page));
    }
  }
  const keys = new Set([...rival.keys(), ...mine.keys()]);
  const entries = Array.from(keys, (key) => {
    const a = mine.get(key);
    const b = rival.get(key);
    const gsc = observed.get(key);
    const status = classify(a, b, !!gsc, hasBaseline);
    return {
      keyword: b?.keyword ?? a?.keyword ?? key,
      ownRank: a?.position ?? null,
      rivalRank: b?.position ?? null,
      ownUrl: a?.url ?? null,
      rivalUrl: b?.url ?? null,
      gscUrl: gsc?.page ?? null,
      mappedTopic: gsc?.topic,
      volume: b?.searchVolume ?? a?.searchVolume ?? null,
      difficulty: b?.keywordDifficulty ?? a?.keywordDifficulty ?? null,
      status,
      review: status === "Check coverage" || status === "Behind",
    };
  });
  const groups = new Map<string, typeof entries>();
  for (const entry of entries) {
    const topic =
      entry.mappedTopic ??
      topicFor(seeds, entry.keyword, entry.rivalUrl ?? entry.ownUrl ?? "");
    const group = groups.get(topic) ?? [];
    group.push(entry);
    groups.set(topic, group);
  }
  const topics = Array.from(groups, ([name, items]) => ({
    name,
    mapped: mapped.has(name),
    own: items.filter((item) => item.ownRank !== null).length,
    rival: items.filter((item) => item.rivalRank !== null).length,
    review: items.filter((item) => item.review).length,
    items: sort(
      items,
      (a, b) =>
        Number(b.review) - Number(a.review) ||
        (b.volume ?? -1) - (a.volume ?? -1),
    ),
  }));
  return {
    topics: sort(
      topics,
      (a, b) => b.review - a.review || b.rival - a.rival || b.own - a.own,
    ),
    shared: entries.filter(
      (row) => row.ownRank !== null && row.rivalRank !== null,
    ).length,
    behind: entries.filter((row) => row.status === "Behind").length,
    check: entries.filter((row) => row.status === "Check coverage").length,
    hasBaseline,
  };
}
