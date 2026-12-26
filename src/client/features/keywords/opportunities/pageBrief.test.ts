import { it, expect } from "vitest";
import { candidatePages, buildPlan } from "./topicPlan";
import { briefContext, localDraft, compareSnippets } from "./pageBrief";
import { handoff } from "./briefHandoff";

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
const plan = buildPlan(
  candidatePages([
    term("ski lessons pricing", 90, lesson + "?private=1#section"),
    term("ski lessons prices"),
    term("buy ski lessons"),
    term("ski lessons guide"),
  ]),
  start,
  1,
);
const topic = plan.topics[0];
const ctx = briefContext(plan, topic.pillar.id);
const snapshot = {
  asOf: start,
  market: { country: "United States", locationCode: 2840, languageCode: "en" },
};
it("preserves page scope, schedule and link direction", () => {
  expect(ctx).toMatchObject({
    role: "pillar",
    week: start,
    related: ["ski lessons prices"],
    url: lesson,
  });
  expect(ctx.links).toHaveLength(2);
  const support = briefContext(plan, topic.supports[0].id);
  expect(support).toMatchObject({
    role: "support",
    week: "2027-01-06",
    links: [{ target: lesson, anchor: ctx.keyword }],
  });
  expect(localDraft(support, "en").outline[1].heading).toBe(
    "Before placing an order",
  );
});
it("renders bilingual, evidence-aware tasks and neutralizes unsafe Markdown", () => {
  const zh = localDraft(ctx, "zh");
  const file = handoff({
    ctx,
    draft: { ...zh, title: "[bait](javascript:alert)\n# <img>" },
    language: "zh",
    source: "Local",
    snapshot,
  });
  expect(file.markdown).toContain("H2 · 费用与适用条件");
  expect(file.markdown).toContain("- [ ] ");
  expect(file.markdown).not.toMatch(/private|\n# <img>|\[bait\]\(/);
  expect(localDraft(ctx, "en").questions).toContain(
    "Which charges can change the final cost?",
  );
});
function row(url: string, title = "Pricing") {
  return { rank: 1, url, title, description: "" };
}
const results = [
  row("https://www.one.com/ski?q=secret"),
  row("https://one.com/more"),
  row("https://sub.example.com/"),
  row("https://user@other.com/"),
  row("javascript:alert"),
  row("https://two.com/", "教程"),
];
it("requires two independent hosts after removing the site and unsafe URLs", () => {
  expect(compareSnippets(results, "example.com", null, "")).toMatchObject({
    hosts: 2,
    signals: [],
  });
});
it("distinguishes absent, matching and nonmatching excerpts without exporting the input", () => {
  const compare = (excerpt: string) =>
    compareSnippets(
      [row("https://two.com/ski?token=test", "价格"), ...results],
      "example.com",
      null,
      excerpt,
    );
  expect(compare("").signals[0].match).toBeNull();
  expect(compare("费用明细").signals[0].match).toBe(true);
  const report = compare("private draft");
  expect(report.signals[0].match).toBe(false);
  const file = handoff({
    ctx,
    draft: localDraft(ctx, "en"),
    language: "en",
    source: "Local",
    snapshot,
    comparison: report,
  });
  expect(file.markdown).toContain("Missing from excerpt");
  expect(file.markdown).toContain("https://two.com/ski");
  expect(file.markdown).not.toMatch(/token|private|secret/);
});
