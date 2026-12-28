import { it, expect } from "vitest";
import { candidatePages, buildPlan } from "./topicPlan";

const start = "2026-12-30";
const lesson = "https://example.com/lessons";
function term(keyword: string, score = 60, page?: string) {
  return {
    keyword,
    score,
    action: page ? ("refresh" as const) : ("create" as const),
    cacheFresh: false,
    trendFresh: false,
    gsc: page
      ? { query: keyword, page, position: 6, clicks: 5, impressions: 88 }
      : undefined,
  };
}
it("keeps one canonical page and a single task for every query on that URL", () => {
  const input = [
    term("how to ski", 90, lesson + "#intro"),
    term("ski lessons", 70, lesson),
  ];
  const plan = buildPlan(candidatePages(input), start, 2);
  expect(plan.topics).toHaveLength(1);
  expect(plan.topics[0].pillar.url).toBe(lesson);
  expect(plan.topics[0].pillar.terms).toHaveLength(2);
  expect(plan.topics[0].links).toEqual([]);
  expect(plan.calendar).toHaveLength(1);
});
it("consolidates same-intent variants and separates transactional and informational searches", () => {
  const candidates = candidatePages([
    term("ski lessons pricing", 70, lesson),
    term("ski lessons prices"),
    term("buy ski lessons"),
    term("ski lessons guide"),
  ]);
  const { topics } = buildPlan(candidates, start, 2);
  expect(topics).toHaveLength(1);
  expect(topics[0].pillar.terms).toHaveLength(2);
  expect(topics[0].supports.map((p) => p.intent)).toEqual([
    "transactional",
    "informational",
  ]);
  expect(topics[0].links).toHaveLength(4);
});
it("groups Chinese modifiers and keeps independent topics separate", () => {
  const input = [
    term("滑雪课程"),
    term("滑雪课程价格"),
    term("如何滑雪课程"),
    term("滑雪装备"),
  ];
  const { topics } = buildPlan(candidatePages(input), start, 2);
  expect(topics).toHaveLength(2);
  expect(
    topics.find((t) => t.pillar.keyword === "滑雪课程")?.supports,
  ).toHaveLength(2);
});
it("respects saved intent and prevents model groups from joining different sites", () => {
  const input = [
    {
      ...term("classes", 90, lesson),
      cacheFresh: true,
      saved: {
        keyword: "classes",
        volume: 400,
        difficulty: 22,
        intent: "transactional",
        fetchedAt: "2026-12-25",
      },
    },
    term("ski trips", 60, "https://travel.example.com/ski"),
  ];
  const { topics } = buildPlan(candidatePages(input), start, 1, [
    {
      pages: [
        { id: 0, intent: "commercial" },
        { id: 1, intent: "informational" },
      ],
    },
  ]);
  expect(topics[0].pillar).toMatchObject({
    intent: "transactional",
    source: "saved",
  });
  expect(topics[1].pillar).toMatchObject({
    intent: "informational",
    source: "AI",
  });
  expect(topics.flatMap((t) => t.links)).toEqual([]);
});
it("keeps unsafe URLs and unscored terms out of the plan and never schedules monitor-only pages", () => {
  const input = [
    term("unsafe", 90, "javascript:bad()"),
    { ...term("uncertain"), score: null },
    { ...term("observe", 91, lesson), action: "monitor" as const },
  ];
  const plan = buildPlan(candidatePages(input), start, 2);
  expect(plan.held).toEqual(["unsafe", "uncertain"]);
  expect(plan.calendar).toEqual([]);
  expect(plan.topics).toHaveLength(1);
});
it("keeps a pillar ahead of higher-scoring child pages and rolls weeks into the new year", () => {
  const candidates = candidatePages([
    term("ski lessons for kids", 88),
    term("ski lessons for beginners", 94),
    term("ski lessons", 45, lesson),
  ]);
  const plan = buildPlan(candidates, start, 2);
  expect(plan.calendar.map((p) => [p.keyword, p.weekOf])).toEqual([
    ["ski lessons", start],
    ["ski lessons for beginners", start],
    ["ski lessons for kids", "2027-01-06"],
  ]);
  expect(plan.topics[0].links[0]).toEqual({
    from: 2,
    to: 0,
    anchor: "ski lessons for beginners",
  });
});
it("advances time-sensitive topics ahead of higher-scoring evergreen topics", () => {
  const inputs = [
    term("equipment", 94),
    {
      ...term("family holidays", 55),
      action: "plan" as const,
      trendFresh: true,
      trends: {
        keyword: "family holidays",
        window: null,
        change: null,
        seasonal: { prepare: 1, month: 2, hits: 2, years: 2 },
      },
    },
  ];
  const plan = buildPlan(candidatePages(inputs), start, 1);
  expect(plan.calendar[0]).toMatchObject({
    keyword: "family holidays",
    prepare: 1,
  });
});
