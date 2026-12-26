import { expect, it } from "vitest";
import {
  rankOpportunities,
  readAdsPlan,
  readTrendSignals,
  type Snapshot,
} from "./scoring";
const market = {
  locationCode: 2840,
  languageCode: "en",
  country: "United States",
};
const saved = {
  keyword: "Ski lessons",
  volume: 900,
  difficulty: 25,
  fetchedAt: "2026-12-19",
  intent: null,
};
const hit = {
  query: "ski  lessons",
  page: "https://example.org/ski",
  position: 6.5,
  impressions: 999,
  clicks: 35,
};
const snapshot = {
  domain: "example.org",
  draftOwner: "writer",
  market,
  saved: [saved],
  asOf: "2026-12-25",
  gsc: {
    rows: [hit],
    status: "ready",
    truncated: false,
    startDate: "2026-11-25",
    endDate: "2026-12-22",
  },
} satisfies Snapshot;
const term = {
  keyword: "Ｓki lessons",
  averageMonthlySearches: 9999,
  adCompetitionIndex: 99,
  monthly: [{ date: "2026-11" }],
};
const plan = {
  ok: true,
  source: "google_ads_api",
  locationCode: 2840,
  languageId: 1000,
  rows: [term],
};
const ads = readAdsPlan(JSON.stringify(plan), market);
const timeline =
  "Month,ski lessons: (United States)\n2026-06,10\n2026-07,10\n2026-08,10\n2026-09,20\n2026-10,20\n2026-11,20";
const trends = readTrendSignals(timeline, snapshot);

it("merges normalized terms once, keeps Ads volume separate from organic difficulty and shows four contributions", () => {
  expect(rankOpportunities(snapshot, { ads, trends })).toMatchObject([
    {
      keyword: "ski lessons",
      volume: 9999,
      difficulty: 25,
      action: "refresh",
      score: 95,
      coverage: 4,
      factors: { demand: 30, ranking: 30, ease: 15, timing: 20 },
    },
  ]);
});
it.each([{ locationCode: 2826 }, { languageId: 1003 }, { rows: [term, term] }])(
  "refuses ambiguous or cross-market Ads rows %j",
  (change) => {
    expect(() =>
      readAdsPlan(JSON.stringify({ ...plan, ...change }), market),
    ).toThrow();
  },
);
it("rejects mismatched Trends locations and non-timeline exports", () => {
  expect(() =>
    readTrendSignals(timeline.replace("United States", "Canada"), snapshot),
  ).toThrow(/project country/);
  expect(() => readTrendSignals("Region,term\nWest,84", snapshot)).toThrow(
    /over time/,
  );
});
it("preserves an explicit zero rather than substituting a cached estimate", () => {
  const [row] = rankOpportunities(snapshot, {
    ads: [{ ...ads[0], volume: 0 }],
    trends: [],
  });
  expect(row.volume).toBe(0);
  expect(row.factors).toMatchObject({ demand: 0, timing: null });
});
it("requires absolute demand evidence before scoring a topic even with increasing interest", () => {
  const [row] = rankOpportunities(
    { ...snapshot, saved: [], gsc: { ...snapshot.gsc, rows: [] } },
    { trends, ads: [] },
  );
  expect(row).toMatchObject({ action: "verify", score: null, coverage: 1 });
});
it("ignores old metric snapshots and historical trend scores", () => {
  const [row] = rankOpportunities(
    { ...snapshot, asOf: "2027-12-25" },
    { ads, trends },
  );
  expect(row.factors).toEqual({
    ranking: 30,
    ease: null,
    timing: null,
    demand: null,
  });
});
it("uses the fresh cache when an old Ads file is loaded", () => {
  expect(
    rankOpportunities(snapshot, {
      ads: [{ ...ads[0], lastMonth: "2024-01" }],
      trends: [],
    })[0],
  ).toMatchObject({ volume: 900, volumeSource: "Saved" });
});
it("carries January preparation dates into the previous December without counting momentum twice", () => {
  const peak = { month: 2, prepare: 1, hits: 3, years: 3 };
  const [row] = rankOpportunities(snapshot, {
    ads,
    trends: [{ ...trends[0], seasonal: peak }],
  });
  expect(row.action).toBe("plan");
  expect(row.factors.timing).toBe(20);
});
it("prefers the best normalized GSC match and avoids refreshing a top-three result", () => {
  const gsc = {
    ...snapshot.gsc,
    rows: [hit, { ...hit, query: "SKI LESSONS", position: 2 }],
  };
  const rows = rankOpportunities({ ...snapshot, gsc }, { ads, trends });
  expect(rows).toMatchObject([{ action: "monitor", gsc: { position: 2 } }]);
});
it("keeps the shortlist usable with no connected property", () => {
  const gsc = { ...snapshot.gsc, status: "disconnected" as const, rows: [] };
  const rows = rankOpportunities({ ...snapshot, gsc }, { ads, trends: [] });
  expect(rows[0]).toMatchObject({
    action: "create",
    score: 45,
    factors: { ranking: null },
  });
});
