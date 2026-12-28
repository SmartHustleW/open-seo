import { expect, it } from "vitest";
import {
  composeArticle,
  reviewArticle,
  articleMarkdown,
} from "@/shared/articleReview";
import { articleKey } from "./articleHistory";
import { localDraft, type Context } from "./pageBrief";
const ctx: Context = {
  keyword: "ski lessons",
  url: null,
  intent: "commercial",
  intentSource: "saved",
  score: 62,
  week: null,
  action: "create",
  role: "pillar",
  related: ["ski lessons pricing"],
  links: [],
};
const base = "# Ski lessons\n## Your options\n";
it.each(["en", "zh"] as const)(
  "requires replacement of scaffold instructions in %s",
  (language) => {
    const draft = localDraft(ctx, language);
    const text = composeArticle(draft, language);
    expect(text).toContain("### " + draft.outline[0].subheading);
    const report = reviewArticle(text, [ctx.keyword], "");
    expect(report.pending).toContain(3);
    expect(report).toMatchObject({
      ready: false,
      score: 0,
    });
  },
);
it("counts unique phrases only in prose and distinguishes related bilingual concepts", () => {
  const text =
    base +
    "Ski lessons help beginners. 费用请向学校确认。 <https://example.com/rates>";
  const terms = [
    "ski lessons",
    "SKI LESSONS",
    "ski lessons pricing",
    "rates",
    "ski",
    "less",
  ];
  expect(reviewArticle(text, terms, "")).toMatchObject({
    score: 40,
    total: 5,
    missing: ["ski lessons pricing", "rates", "less"],
    topics: [{ name: "Pricing", present: true }],
    ready: true,
  });
});
it("flags claims independently, even when another line has a source", () => {
  const text =
    base +
    "A group has 6 participants.\nVerify the schedule. <https://example.org/2026>";
  expect(reviewArticle(text, [], "")).toMatchObject({
    ready: false,
    claims: [{ line: 3, urls: [] }],
  });
  expect(
    reviewArticle(
      text.replace(
        "6 participants.",
        "6 participants. <https://example.org/size>",
      ),
      [],
      "",
    ).ready,
  ).toBe(true);
});
it("rejects unsafe sources and escapes untrusted markup on export", () => {
  const text =
    base +
    "费用为 100 元 <https://writer:secret@example.org/>\n<img> [click](javascript:bad)\n出处 <https://example.org/guide>";
  expect(reviewArticle(text, [], "")).toMatchObject({
    ready: false,
    invalid: [3, 4],
  });
  expect(articleMarkdown(text)).not.toMatch(/secret|<img>|\[click\]\(/);
  expect(articleMarkdown(text)).toContain("<https://example.org/guide>");
});
it("finds normalized repeated paragraphs inside the article and against a separate page", () => {
  const repeated = "Confirm your lesson schedule before you arrive.";
  const text =
    base +
    repeated +
    "\n" +
    repeated.toUpperCase() +
    "\n请出发前核对集合地点。";
  expect(reviewArticle(text, [], "请出发前核对集合地点！")).toMatchObject({
    ready: false,
    duplicates: [{ line: 4, other: 3 }, { line: 5 }],
  });
});
it("separates stored versions by account, project, market, page and language", () => {
  const scope = {
    draftOwner: "u",
    market: {
      country: "United States",
      locationCode: 2840,
      languageCode: "en",
    },
  };
  const keys = [
    articleKey("p", scope, ctx, "en"),
    articleKey("q", scope, ctx, "en"),
    articleKey("p", { ...scope, draftOwner: "v" }, ctx, "en"),
    articleKey(
      "p",
      { ...scope, market: { ...scope.market, locationCode: 2124 } },
      ctx,
      "en",
    ),
    articleKey("p", scope, ctx, "zh"),
    articleKey("p", scope, { ...ctx, url: "https://site.test/lessons" }, "en"),
  ];
  expect(new Set(keys).size).toBe(keys.length);
});

it("separates a pricing heading and first-time advice from a ranking claim", () => {
  const report = reviewArticle(
    "# 滑雪课程\n## 费用与适用条件\n第一次上课，先选好场地。\n全市排名第一。",
    [],
    "",
  );
  expect(report.claims.map((c) => c.line)).toEqual([4]);
});
