import { sortBy } from "remeda";
import { z } from "zod";
import { plannerLanguages } from "@/shared/google-ads-planner";
import {
  getIsoCountryCode,
  isSupportedLocationCode,
} from "@/shared/keyword-locations";
import { normalizeKeyword } from "@/shared/keyword-text";
import type { actions } from "@/shared/keyword-opportunities";
import type { loadKeywordOpportunities } from "@/serverFunctions/keywordOpportunities";
import { readTrends } from "../trends/readTrends";
import { timelineReport } from "../trends/analysis";

export type Snapshot = Awaited<ReturnType<typeof loadKeywordOpportunities>>;
const plan = z.object({
  source: z.literal("google_ads_api"),
  ok: z.literal(true),
  locationCode: z.number().int(),
  languageId: z.number().int(),
  rows: z
    .array(
      z.object({
        keyword: z.string().trim().min(1).max(256),
        averageMonthlySearches: z.number().int().nonnegative().nullable(),
        monthly: z
          .array(
            z.object({ date: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) }),
          )
          .max(60),
      }),
    )
    .min(1)
    .max(100),
});

function unique<T extends { keyword: string }>(rows: T[]) {
  const terms = new Set(rows.map((row) => normalizeKeyword(row.keyword)));
  if (terms.size !== rows.length || terms.has(""))
    throw new Error("Use distinct, non-empty keywords in one market.");
  return rows;
}

export function readAdsPlan(text: string, market: Snapshot["market"]) {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("Choose a valid Google Ads planner JSON file.");
  }
  const parsed = plan.safeParse(raw);
  if (!parsed.success)
    throw new Error("Choose a Google Ads planner JSON export with 1–100 rows.");
  const { locationCode, languageId, rows } = parsed.data;
  const language = plannerLanguages.find(([, , id]) => id === languageId)?.[0];
  if (locationCode !== market.locationCode || language !== market.languageCode)
    throw new Error("The Ads country and language must match the project.");
  return unique(
    rows.map((row) => ({
      keyword: row.keyword,
      volume: row.averageMonthlySearches,
      lastMonth: row.monthly.at(-1)?.date ?? null,
    })),
  );
}

export function readTrendSignals(text: string, snapshot: Snapshot) {
  const input = readTrends(text);
  if (input.kind !== "timeline")
    throw new Error("Choose an Interest over time CSV.");
  const { market, asOf } = snapshot;
  if (!isSupportedLocationCode(market.locationCode))
    throw new Error("Set a supported project country first.");
  const code = getIsoCountryCode(market.locationCode).toUpperCase();
  const names = [
    market.country,
    code,
    ...["en", "zh-CN", "zh-TW"].map((locale) =>
      new Intl.DisplayNames([locale], { type: "region" }).of(code),
    ),
  ];
  const report = timelineReport(input, asOf);
  if (!report.length) throw new Error("The export has no complete periods.");
  const window = report.window;
  return unique(
    report.rows.map((row) => {
      const match = /^(.+)[:：]\s*[（(](.+)[）)]$/.exec(row.label);
      if (!match || !names.includes(match[2].trim()))
        throw new Error(
          "Use a Trends export with the project country in each column heading.",
        );
      return {
        keyword: match[1].trim(),
        change: row.change,
        seasonal: row.seasonal,
        window,
      };
    }),
  );
}

export type Imports = {
  ads: ReturnType<typeof readAdsPlan>;
  trends: ReturnType<typeof readTrendSignals>;
};
type Evidence = {
  keyword: string;
  saved?: Snapshot["saved"][number];
  gsc?: Snapshot["gsc"]["rows"][number];
  ads?: Imports["ads"][number];
  trends?: Imports["trends"][number];
};
function recent(date: string, asOf: string, days: number) {
  const age = Date.parse(asOf) - Date.parse(date);
  return age >= 0 && age <= days * 86400000;
}
function sourceMetrics({ ads, saved, trends }: Evidence, asOf: string) {
  const cacheFresh =
    !!saved?.fetchedAt && recent(saved.fetchedAt.slice(0, 10), asOf, 90);
  const adsStale =
    !!ads?.lastMonth && !recent(ads.lastMonth + "-01", asOf, 120);
  const adsVolume = adsStale ? null : ads?.volume;
  const volume = adsVolume ?? (cacheFresh ? saved?.volume : null) ?? null;
  const volumeSource =
    volume === null ? null : adsVolume != null ? "Ads" : "Saved";
  const difficulty = cacheFresh ? (saved?.difficulty ?? null) : null;
  const trendFresh =
    !!trends?.window && recent(trends.window.endExclusive, asOf, 90);
  const change = trendFresh ? (trends?.change ?? null) : null;
  return {
    cacheFresh,
    adsStale,
    volume,
    volumeSource,
    difficulty,
    trendFresh,
    change,
  };
}

function evaluate(item: Evidence, asOf: string) {
  const { gsc, trends } = item;
  const metrics = sourceMetrics(item, asOf);
  const { volume, difficulty, change, trendFresh } = metrics;
  const peak = trendFresh ? trends?.seasonal : null;
  const month = Number(asOf.slice(5, 7));
  const planSoon = !!peak && (peak.prepare - month + 12) % 12 <= 1;
  const withinReach = !!gsc && gsc.position > 3 && gsc.position <= 20;
  const hasDemand = (volume ?? 0) > 0 || (gsc?.impressions ?? 0) > 0;
  const factors = {
    demand:
      volume === null
        ? null
        : Math.round(Math.min(30, 7.5 * Math.log10(1 + Math.max(0, volume)))),
    ranking: gsc
      ? Math.round(
          Math.min(15, 5 * Math.log10(1 + Math.max(0, gsc.impressions))) +
            (withinReach ? (gsc.position <= 10 ? 15 : 10) : 0),
        )
      : null,
    ease:
      difficulty === null
        ? null
        : Math.round(Math.max(0, Math.min(100, 100 - difficulty)) / 5),
    timing:
      change === null && !planSoon
        ? null
        : Math.max(
            planSoon ? 15 : 0,
            Math.round(Math.min(20, Math.max(0, change ?? 0) / 5)),
          ),
  };
  const available = Object.values(factors).filter((v) => v !== null);
  const score = hasDemand ? available.reduce((a, b) => a + b, 0) : null;
  let action: keyof typeof actions = "verify";
  if (hasDemand) {
    if (planSoon) action = "plan";
    else if (gsc)
      action = withinReach && gsc.impressions >= 30 ? "refresh" : "monitor";
    else action = "create";
  }
  return {
    ...item,
    ...metrics,
    score,
    action,
    factors,
    coverage: available.length,
  };
}

export function rankOpportunities(snapshot: Snapshot, imports: Imports) {
  const byKeyword = new Map<string, Evidence>();
  function entry(text: string) {
    const keyword = normalizeKeyword(text);
    const item = byKeyword.get(keyword) ?? { keyword };
    byKeyword.set(keyword, item);
    return item;
  }
  for (const row of snapshot.saved) entry(row.keyword).saved ??= row;
  for (const row of snapshot.gsc.rows) {
    const existing = entry(row.query);
    if (!existing.gsc || row.position < existing.gsc.position)
      existing.gsc = row;
  }
  for (const row of imports.ads) entry(row.keyword).ads = row;
  for (const row of imports.trends) entry(row.keyword).trends = row;
  return sortBy(
    [...byKeyword.values()].map((item) => evaluate(item, snapshot.asOf)),
    [(row) => row.score ?? -1, "desc"],
    [(row) => row.coverage, "desc"],
    (row) => row.keyword,
  );
}
export type Opportunity = ReturnType<typeof rankOpportunities>[number];
