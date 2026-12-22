import { describe, expect, it } from "vitest";
import { buildContentBrief } from "@/shared/editorial/buildContentBrief";
import { buildTopicMap } from "@/shared/editorial/buildTopicMap";
import { hybridIndex, tokens } from "@/shared/editorial/hybridSearch";
import {
  analyzeTopic,
  originOf,
  semanticCorpus,
} from "@/shared/editorial/semanticAnalysis";
import {
  cleanPage,
  eligiblePages,
  parseSources,
  sources,
  type AuditPage,
} from "@/shared/editorial/semanticSource";

const property = "https://example.test/";
const url = property + "convert";
const app = property + "app";
const page = (address: string, title: string): AuditPage => ({
  url: address,
  title,
  metaDescription: null,
  fetchClass: "ok",
  statusCode: 200,
  isIndexable: true,
});
const query = (text: string, target = url, impressions = 100) => ({
  query: text,
  page: target,
  topic: "currency converter",
  impressions,
  clicks: 1,
  priority: 60,
  position: 7,
  peerCtr: null,
  lowCtr: false,
});
const pages = [
  page(url, "Best currency converter"),
  page(app, "Currency converter download"),
];
const rows = [
  query("best currency converter"),
  query("currency converter guide", url, 70),
  query("currency converter download", app, 30),
];
function run(
  input: Parameters<typeof buildTopicMap>[0] = rows,
  audit = pages,
  extra?: unknown,
  scope = property,
) {
  const topics = buildTopicMap(input, audit);
  const topic = topics[0];
  const eligible = eligiblePages(audit, scope);
  const docs = sources(
    eligible,
    extra
      ? parseSources(JSON.stringify(extra), eligible, scope)
      : new Map<string, never>(),
  );
  const corpus = semanticCorpus(originOf(topic), topics, docs);
  const report = analyzeTopic(topic, corpus, scope);
  return { topic, corpus, report };
}

describe("Local hybrid search", () => {
  const doc = (title: string, description = "") => ({
    url: property + title,
    title,
    description,
    passages: [],
  });
  it("weights titles, normalizes length and bounds the hybrid score", () => {
    const hits = hybridIndex([
      doc("rates", "chart"),
      doc("chart", "rates " + "extra ".repeat(70)),
      doc("", "rates chart extra"),
    ])("rates");
    const [title, body, longBody] = hits;
    expect(hits.map((hit) => hit.page.title)).toEqual(["rates", "", "chart"]);
    expect(title.bm25).toBeGreaterThan(body.bm25);
    expect(body.bm25).toBeGreaterThan(longBody.bm25);
    expect(hits.every((h) => h.score > 0 && h.score <= 1)).toBe(true);
  });
  it("uses shared page concepts for context-only results", () => {
    const search = hybridIndex([
      doc("automobile vehicle"),
      doc("vehicle"),
      doc("rates"),
    ]);
    expect(search("automobile").map((h) => h.page.title)).toEqual([
      "automobile vehicle",
      "vehicle",
    ]);
    expect(search("automobile")[1]).toMatchObject({ bm25: 0, matched: [] });
    expect(search("automobile")[1].cosine).toBeGreaterThan(0);
    expect(search("absent")).toEqual([]);
    expect(hybridIndex([])("query")).toEqual([]);
  });
  it("matches normalized English and overlapping Han pairs", () => {
    expect(tokens("The ＢＡＮＫ 汇率转换")).toEqual([
      "bank",
      "汇率",
      "率转",
      "转换",
    ]);
    const { report } = run(
      [{ ...query("汇率转换教程"), topic: "最佳汇率转换" }],
      [page(url, "在线汇率转换指南")],
    );
    expect(report.coverage).toBe(100);
    expect(report.entity?.name).toBe("汇率转换");
  });
});

describe("Evidence boundaries", () => {
  it("filters technical failures, conflicting canonicals and unrelated URL prefixes", () => {
    const candidates = [
      { ...pages[0], canonicalUrl: "/convert#top" },
      { ...pages[1], headerCanonicalUrl: url },
      { ...page(property + "a", "a"), isIndexable: false },
      { ...page(property + "b", "b"), fetchClass: "blocked" },
      { ...page(property + "c", "c"), statusCode: 301 },
      { ...page(property + "d", "d"), canonicalUrl: "https://other.test/" },
    ];
    expect([...eligiblePages(candidates, property).keys()]).toEqual([url]);
    expect(cleanPage(url + "#key", property)).toBe(url);
    for (const unsafe of [
      url + "?token=123",
      "javascript:alert(1)",
      "https://bad@example.test/",
      "https://badexample.test/",
    ])
      expect(cleanPage(unsafe, "sc-domain:example.test")).toBeNull();
    expect(cleanPage(url, property + "docs/")).toBeNull();
  });
  it("keeps sibling domains out of search, overlap checks and entity counts", () => {
    const sister = "https://other.example.test/";
    const { report, corpus } = run(
      [
        {
          ...query("currency converter guide"),
          overlap: { page: sister, impressions: 50, position: 8 },
        },
        { ...query("guide", sister, 20), topic: "Guide" },
      ],
      [...pages, page(sister, "Currency converter guide")],
      undefined,
      "sc-domain:example.test",
    );
    expect(corpus.entities).toHaveLength(1);
    expect(report.findings[0]).toMatchObject({
      status: "Possible gap",
      competing: null,
    });
    expect(corpus.search("guide")).toEqual([]);
  });
  it("rejects malformed imports, duplicate URLs, oversized fields and unsafe links", () => {
    const accepted = eligiblePages(pages, property);
    const item = { url, text: "content" };
    for (const invalid of [
      [],
      [item, { ...item, url: url + "#copy" }],
      [{ url }],
      [{ ...item, url: property + "absent" }],
      [{ ...item, other: true }],
      [{ url, text: "a".repeat(20001) }],
      [{ url, links: ["data:text/html,x"] }],
      [{ url, links: Array(501).fill("/app") }],
    ])
      expect(() =>
        parseSources(JSON.stringify(invalid), accepted, property),
      ).toThrow();
  });
  it("excludes unverified queries even if another page has matching text", () => {
    const { report } = run([
      rows[0],
      query("currency converter download", property + "missing", 50),
    ]);
    expect(report).toMatchObject({
      coverage: 100,
      inspected: 100,
      total: 150,
      links: [],
    });
    expect(report.findings[1]).toMatchObject({
      status: "Unverified",
      signal: null,
    });
    expect(run(rows, []).report.coverage).toBeNull();
    expect(run(rows, []).report.entity?.salience).toBeNull();
  });
});

describe("Semantic review", () => {
  it("weights sampled impressions by evidence and separates salience from coverage", () => {
    const { report } = run();
    expect(report).toMatchObject({
      coverage: 65,
      covered: 130,
      inspected: 200,
      entity: { salience: 100, titles: 2 },
    });
    expect(report.findings.map((f) => f.status)).toEqual([
      "On page",
      "Possible gap",
      "On page",
    ]);
    expect(report.links).toEqual([
      {
        from: url,
        to: app,
        anchor: "currency converter download",
        checked: false,
      },
    ]);
  });
  it("requires the subject and requested attribute within a single passage", () => {
    const separated = run(rows, pages, [
      { url, text: "currency converter\nA guide for beginners" },
    ]);
    expect(separated.report.coverage).toBe(65);
    const together = run(rows, pages, [
      { url, text: "currency converter tutorial" },
    ]);
    expect(together.report.coverage).toBe(100);
    expect(together.report.findings[1].signal?.source).toBe("Passage");
  });
  it("distinguishes a verified alternative from a missing answer and suppresses existing links", () => {
    const { report } = run([query("currency converter download")], pages, [
      { url, links: [] },
    ]);
    expect(report.findings[0]).toMatchObject({
      status: "Elsewhere",
      signal: { url: app },
    });
    expect(report.links[0]).toMatchObject({ checked: true, to: app });
    expect(
      run(rows, pages, [{ url, links: ["/app#install"] }]).report.links,
    ).toEqual([]);
  });
  it("requires supporting evidence for both URLs before flagging shared intent", () => {
    const input = [
      rows[0],
      { ...rows[2], overlap: { page: url, impressions: 30, position: 7 } },
    ];
    expect(run(input).report.findings[1].competing?.risk).toBe(
      "Compare intent",
    );
    const { report } = run(input, pages, [
      { url, text: "Install a currency converter" },
    ]);
    expect(report.findings[1].competing?.risk).toBe("Shared intent");
    expect(report.links).toEqual([]);
    expect(run(input, [pages[1]]).report.findings[1].competing?.risk).toBe(
      "Audit needed",
    );
  });
  it("exports a connected graph with distinct node kinds and valid endpoints", () => {
    const { graph } = run().report;
    const ids = new Set(graph.nodes.map((n) => n.id));
    expect(ids.size).toBe(graph.nodes.length);
    expect(graph.edges.every((e) => ids.has(e.from) && ids.has(e.to))).toBe(
      true,
    );
    expect(graph.edges).toContainEqual({
      from: "page|" + url,
      relation: "suggested link",
      to: "page|" + app,
    });
  });
  it("keeps private passage text and outdated suggestions out of both handoffs", () => {
    const { topic, report } = run(rows, pages, [
      {
        url,
        text: "Private example currency converter tutorial",
        links: ["/app"],
      },
    ]);
    const map = {
      topics: [topic],
      analysis: report,
      range: { startDate: "2026-05-01", endDate: "2026-05-28" },
      auditDate: null,
    };
    for (const lang of ["en", "zh"] as const) {
      const brief = buildContentBrief(map, { topic }, lang);
      expect(brief.markdown).toContain(
        lang === "zh" ? "导入的正文片段" : "Imported passage",
      );
      expect(brief.task.brief).toEqual(brief.markdown);
      expect(brief.markdown).not.toMatch(
        /Private example|Check for a missing answer|检查正文是否遗漏答案|Suggested anchor|候选锚文本/,
      );
    }
    expect(JSON.stringify(report.graph)).not.toContain("Private example");
    const detached = { ...map, analysis: { ...report, topicId: "other" } };
    expect(buildContentBrief(detached, { topic }, "en").markdown).not.toContain(
      "Semantic review",
    );
  });
});

describe("incremental page indexing", () => {
  it("reuses unchanged audit terms, invalidates changed text or metadata and evicts removed pages", () => {
    const cache = new Map<
      string,
      { key: string; counts: Map<string, number> }
    >();
    const first = {
      url,
      title: "Converter",
      description: "",
      passages: ["guide"],
      revision: "1",
    };
    const second = { ...first, url: app, passages: ["mobile"] };
    hybridIndex([first, second], cache);
    const original = cache.get(url)?.counts;
    const oldApp = cache.get(app)?.counts;
    const next = hybridIndex(
      [first, { ...second, revision: "2", passages: ["tablet"] }],
      cache,
    );
    expect(cache.get(url)?.counts).toBe(original);
    expect(cache.get(app)?.counts).not.toBe(oldApp);
    expect(next("mobile")).toEqual([]);
    expect(next("tablet")[0].page.url).toBe(app);
    hybridIndex([{ ...first, title: "New title" }], cache);
    expect(cache.get(url)?.counts).not.toBe(original);
    expect(cache.has(app)).toBe(false);
    hybridIndex(
      [{ ...first, revision: undefined, passages: ["manual data"] }],
      cache,
    );
    expect(cache.size).toBe(0);
  });
});
