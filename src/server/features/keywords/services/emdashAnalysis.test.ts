import { expect, it } from "vitest";
import { analyzeEmdash } from "./emdashAnalysis";
import type { IndexedArticle } from "./emdashRead";
const a = {
  id: "1",
  url: "https://example.com/1",
  title: "Ski lessons",
  body: "See ski equipment checklist for private lessons.",
  locale: "en",
  updatedAt: "2025-01-01",
  links: [],
  pending: false,
  partial: false,
  headings: [],
} satisfies IndexedArticle;
const b = {
  ...a,
  id: "2",
  url: "https://example.com/2",
  title: "Ski equipment checklist",
  body: "Private lessons",
  updatedAt: null,
};
const none = { current: [], previous: [], pairs: [] };
const today = "2026-01-01";
const row = (keys: string[], clicks: number, impressions: number) => ({
  keys,
  clicks,
  impressions,
  ctr: clicks / impressions,
});
it("scores only supported signals, filters small overlaps and ignores other URLs", () => {
  const result = analyzeEmdash(
    [a, b],
    [],
    {
      current: [row([a.url], 16, 1800)],
      previous: [row([a.url], 20, 2000), row([b.url], 80, 1300)],
      pairs: [
        row(["Ski", a.url], 1, 11),
        row(["ski", b.url], 1, 10),
        row(["ski", "elsewhere"], 4, 150),
        row(["other", b.url], 0, 9),
        row(["other", a.url], 0, 22),
      ],
    },
    today,
  );
  expect(result.pages).toMatchObject([
    { priority: 100 },
    { priority: 30, recent: null },
  ]);
  expect(result.conflicts).toEqual([
    {
      query: "ski",
      pages: [
        { url: a.url, impressions: 11 },
        { url: b.url, impressions: 10 },
      ],
      impressions: 21,
    },
  ]);
  expect(JSON.stringify(result)).not.toContain(a.body);
});
it("checks coverage and suggests at most one link per pair in the same language", () => {
  const gap = { keyword: "less", volume: 40 };
  const result = analyzeEmdash(
    [a, b],
    [gap, { keyword: "private lessons", volume: null }],
    none,
    today,
  );
  expect(result.gaps).toEqual([gap]);
  expect(result.entities).toContainEqual({
    label: "private lessons",
    pages: 2,
  });
  expect(result.links).toEqual([{ from: a.url, to: b.url, anchor: b.title }]);
  for (const change of [
    { links: [b.url] },
    { locale: "de" },
    { partial: true },
    { url: "https://other.example/" },
  ]) {
    expect(
      analyzeEmdash([{ ...a, ...change }, b], [], none, today).links,
    ).toEqual([]);
  }
});
it("matches Chinese terms inside sentences and keeps missing metrics unknown", () => {
  const result = analyzeEmdash(
    [
      { ...a, body: "请先看滑雪装备清单。", updatedAt: null },
      { ...b, title: "滑雪装备清单" },
    ],
    [{ keyword: "滑雪装备", volume: null }],
    none,
    today,
  );
  expect(result.links).toHaveLength(1);
  expect(result.gaps).toHaveLength(0);
  expect(result.pages[0]).toMatchObject({
    recent: null,
    prior: null,
    priority: 0,
  });
});
