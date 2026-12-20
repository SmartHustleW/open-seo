import { topicFor, type Topic } from "@/shared/queryTopics";
import type { KeywordIntent } from "@/types/keywords";
import type { GscSearchAnalyticsRow } from "@/server/lib/gscClient";
import type { StrikingDistanceRow } from "./searchPerformanceReport";

// These are query wording hints. Never substitute them for provider intent
// when saving a keyword or acquiring paid metrics.
function inferIntent(text: string): KeywordIntent {
  if (/\b(log ?in|sign in|official site|dashboard)\b|登录|登陆|官网/.test(text))
    return "navigational";
  if (
    /\b(how|what|why|when|where|tutorial|guide)\b|如何|怎么|什么|教程|指南/.test(
      text,
    )
  )
    return "informational";
  if (
    /\b(buy|order|book now|download|subscribe|coupon)\b|购买|下载|订阅|优惠券/.test(
      text,
    )
  )
    return "transactional";
  if (
    /\b(best|top|vs|versus|compare|comparison|reviews?|alternatives?|pricing|prices?)\b|最好|最佳|推荐|对比|测评|价格/.test(
      text,
    )
  )
    return "commercial";
  return "unknown";
}

type Cohort = { count: number; impressions: number; clicks: number };

function peerRate(row: StrikingDistanceRow, cohort: Cohort | undefined) {
  if (!cohort || row.impressions < 100 || cohort.count < 6) return null;
  const otherImpressions = cohort.impressions - row.impressions;
  if (otherImpressions < 500) return null;
  return (cohort.clicks - row.clicks) / otherImpressions;
}

export function researchOpportunities(
  candidates: StrikingDistanceRow[],
  bestPages: StrikingDistanceRow[],
  source: GscSearchAnalyticsRow[],
) {
  // Compare like positions before truncation. The row itself must not
  // influence its benchmark, particularly on a site with one head term.
  const cohorts = new Map<number, Cohort>();
  for (const row of bestPages) {
    if (row.impressions <= 0) continue;
    const rank = Math.round(row.position);
    const group = cohorts.get(rank) ?? { count: 0, impressions: 0, clicks: 0 };
    group.count++;
    group.clicks += row.clicks;
    group.impressions += row.impressions;
    cohorts.set(rank, group);
  }

  const byQuery = new Map(candidates.map((row) => [row.query, row]));
  const overlaps = new Map<
    string,
    { page: string; impressions: number; position: number }
  >();
  for (const row of source) {
    const [query, page] = row.keys ?? [];
    const primary = byQuery.get(query);
    if (
      !primary ||
      !page ||
      primary.page === page ||
      typeof row.position !== "number"
    )
      continue;
    const smaller = Math.min(row.impressions, primary.impressions);
    const larger = Math.max(row.impressions, primary.impressions);
    if (
      smaller < 30 ||
      smaller < larger / 4 ||
      row.position - primary.position > 3
    )
      continue;
    const existing = overlaps.get(query);
    if (!existing || row.impressions > existing.impressions) {
      overlaps.set(query, {
        page,
        impressions: row.impressions,
        position: row.position,
      });
    }
  }

  const topics: Topic[] = [];
  return candidates.map((row) => {
    const text = row.query.normalize("NFKC").toLowerCase();
    const peerCtr = peerRate(row, cohorts.get(Math.round(row.position)));
    const gap =
      peerCtr === null
        ? null
        : Math.max(0, row.impressions * peerCtr - row.clicks);
    const lowCtr = gap !== null && gap >= 3;
    // Transparent triage score, not a ranking prediction. The opportunity
    // list already requires a best page inside the selected position band.
    const reach = Math.min(40, 10 * Math.log10(Math.max(1, row.impressions)));
    const proximity = Math.min(30, Math.max(0, 30 - 1.5 * (row.position - 5)));
    const priority = Math.round(
      reach + proximity + (lowCtr ? Math.min(30, gap) : 0),
    );
    return {
      ...row,
      priority,
      intent: inferIntent(text),
      topic: topicFor(topics, row.query, row.page),
      ctr: row.impressions > 0 ? row.clicks / row.impressions : null,
      peerCtr,
      gap: gap === null ? null : Math.round(gap * 10) / 10,
      lowCtr,
      overlap: overlaps.get(row.query) ?? null,
    };
  });
}
