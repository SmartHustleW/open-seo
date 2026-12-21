import { describe, expect, it } from "vitest";
import { answerResearch } from "@/shared/editorial/answerResearch";
import { buildTopicMap } from "@/shared/editorial/buildTopicMap";
import { buildContentBrief } from "@/shared/editorial/buildContentBrief";
import { originOf, semanticCorpus } from "@/shared/editorial/semanticAnalysis";
import {
  eligiblePages,
  parseSources,
  sources,
} from "@/shared/editorial/semanticSource";

const property = "https://sample.test/";
const base = property + "rates";
const other = property + "compare";
const row = (
  query = "currency converter guide",
  topic = "currency converter",
) => ({
  query,
  page: base,
  topic,
  clicks: 2,
  impressions: 100,
  position: 8,
  priority: 62,
  peerCtr: null,
  lowCtr: false,
});
const guide =
  "Currency converter guide. Step one, enter an amount and choose a currency.";
type Input = { url: string; text: string; schemaTypes?: string[] };

function analyze(input: Input[] = [], rows = [row()]) {
  const pages = [...new Set([base, ...input.map((i) => i.url)])].map((url) => ({
    url,
    title: "Currency converter guide",
    metaDescription: "Step one, select a currency.",
    statusCode: 200,
    isIndexable: true,
    fetchClass: "ok",
  }));
  const topics = buildTopicMap(rows, pages);
  const topic = topics[0];
  const accepted = eligiblePages(pages, "sc-domain:sample.test");
  const extra = input.length
    ? parseSources(JSON.stringify(input), accepted, "sc-domain:sample.test")
    : new Map<string, never>();
  const inventory = sources(accepted, extra);
  const corpus = semanticCorpus(originOf(topic), topics, inventory);
  const report = answerResearch(topic, corpus);
  return { topic, report, hits: report.questions[0].candidates };
}

describe("AI search research", () => {
  it("keeps suggestions separate from observed demand and never cites metadata", () => {
    const { report } = analyze();
    expect(report.passages).toBe(0);
    expect(report.questions.map((q) => q.impressions)).toEqual([
      100,
      null,
      null,
      null,
    ]);
    expect(report.questions.every((q) => q.candidates.length === 0)).toBe(true);
  });
  it("limits observed queries and avoids proposing an angle already in the long tail", () => {
    const rows = [
      ...Array.from({ length: 7 }, (_, i) => row("currency converter " + i)),
      row("what is currency converter"),
    ];
    const { report } = analyze([], rows);
    expect(report.observedTotal).toBe(8);
    expect(report.questions.filter((q) => q.impressions !== null)).toHaveLength(
      6,
    );
    expect(report.questions.some((q) => q.intent === "Definition")).toBe(false);
  });
  it("uses Chinese prompts and traces them to the correct segment", () => {
    const { report } = analyze(
      [
        {
          url: base,
          text: "汇率转换教程，第一步选择币种。\n汇率转换示例。按 7.2 换算，100 美元可兑换 720 元。",
        },
      ],
      [row("汇率转换教程", "汇率转换")],
    );
    expect(
      report.questions.find((q) => q.query === "汇率转换示例")?.candidates[0],
    ).toMatchObject({ number: 2, quantity: true, method: true });
  });
  it("rejects bare headings, cross-passage matches and keywords confined to links", () => {
    const text =
      "Currency converter guide\nCurrency converter results for your trip.\nRead this detailed guide.\nTutorial for https://sample.test/currency-converter-guide and related products.";
    expect(analyze([{ url: base, text }]).hits).toEqual([]);
  });
  it("excludes sibling origins even for a domain property", () => {
    expect(
      analyze([{ url: "https://blog.sample.test/guide", text: guide }]).report
        .passages,
    ).toBe(0);
  });
  it("distinguishes a date, measured quantities, research cues and a source lead", () => {
    const { hits } = analyze([
      {
        url: base,
        text:
          "Intro\n" +
          guide +
          " We tested 20 USD in 2026. https://original.test/quote",
        schemaTypes: ["BlogPosting"],
      },
    ]);
    expect(hits[0]).toMatchObject({
      number: 2,
      reference: true,
      year: true,
      quantity: true,
      method: true,
      schema: "Article",
      overlap: null,
    });
    expect(hits[0].bm25).toBeGreaterThan(0);
  });
  it("does not count credentials, the current URL, or a year embedded in a URL as evidence", () => {
    const text = guide + " https://user:pw@other.test/2026 " + base + "#method";
    expect(analyze([{ url: base, text }]).hits[0]).toMatchObject({
      year: false,
      reference: false,
      schema: "Unknown",
    });
  });
  it("removes duplicate wording and keeps the comparison page and passage number", () => {
    const { hits } = analyze([
      { url: base, text: "Heading\n" + guide },
      { url: other, text: guide },
    ]);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({
      url: other,
      number: 1,
      overlap: 100,
      closest: { url: base, number: 2 },
    });
  });
  it("compares only distinct pages and returns at most three leads", () => {
    const inputs = ["alpha", "beta", "gamma", "delta"].map((name) => ({
      url: property + name,
      text: guide + " " + name + "\n" + guide + " More " + name,
    }));
    const { hits } = analyze(inputs);
    expect(hits).toHaveLength(3);
    expect(new Set(hits.map((h) => h.url)).size).toBe(3);
    expect(
      hits.every(
        (h) =>
          h.closest?.url !== h.url && h.overlap !== null && h.overlap < 100,
      ),
    ).toBe(true);
  });
  it("distinguishes missing markup from unknown types while rejecting injection", () => {
    expect(
      analyze([{ url: base, text: guide, schemaTypes: [] }]).hits[0].schema,
    ).toBe("None reported");
    expect(
      analyze([{ url: base, text: guide, schemaTypes: ["Organization"] }])
        .hits[0].schema,
    ).toBe("Other");
    expect(() =>
      analyze([{ url: base, text: guide, schemaTypes: ["<script>"] }]),
    ).toThrow();
  });
  it("keeps text, pasted links and arbitrary schema labels out of exports and task snapshots", () => {
    const { topic, report } = analyze([
      {
        url: base,
        text: guide + " PrivateData https://private.test/data?secret=abc",
        schemaTypes: ["PrivateData"],
      },
    ]);
    const map = {
      topics: [topic],
      auditDate: null,
      range: { startDate: "2026-06-01", endDate: "2026-06-07" },
      answers: report,
    };
    for (const lang of ["zh", "en"] as const) {
      const brief = buildContentBrief(map, { topic }, lang);
      expect(brief.task.brief).toContain(
        lang === "zh" ? "AI 搜索研究" : "AI search research",
      );
      expect(brief.task.brief).toContain(
        lang === "zh" ? "建议查询" : "Suggested",
      );
      expect(brief.task.brief).toContain(base);
      expect(JSON.stringify([report, brief])).not.toMatch(
        /PrivateData|private\.test|secret=abc|Step one/,
      );
    }
    expect(
      buildContentBrief(
        { ...map, answers: { ...report, topicId: "another" } },
        { topic },
        "en",
      ).markdown,
    ).not.toContain("AI search research");
  });
  it("reports sampling limits explicitly", () => {
    const { report } = analyze([
      { url: base, text: "x\n".repeat(6500) },
      { url: other, text: "y\n".repeat(6000) },
    ]);
    expect(report).toMatchObject({ passages: 12000, totalPassages: 12500 });
  });
});
