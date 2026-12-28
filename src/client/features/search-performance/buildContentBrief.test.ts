import { describe, it, expect } from "vitest";
import {
  buildContentBrief,
  type BriefMap,
} from "@/shared/editorial/buildContentBrief";
import { buildTopicMap } from "@/shared/editorial/buildTopicMap";
import { compareDomains } from "@/shared/editorial/compareDomains";

const base = "https://store.example.com";
const term = "best currency converter";
const download = "currency converter download";
function row(query: string, page: string, priority = 80) {
  return {
    topic: term,
    query,
    page,
    priority,
    clicks: 5,
    impressions: 1000,
    position: 7.15,
    lowCtr: true,
    peerCtr: 0.03,
  };
}
const rows = [row(term, base + "/tool"), row(download, base + "/app", 51)];
const audit = {
  url: base + "/tool",
  statusCode: 200,
  fetchClass: "ok",
  isIndexable: true,
  title: "Best currency converter",
  metaDescription: null,
};
const map: BriefMap = {
  topics: buildTopicMap(rows, [audit]),
  range: { startDate: "2026-05-01", endDate: "2026-05-28" },
  auditDate: "2026-05-29",
};
const target = { topic: map.topics[0] };
function comparison(keyword: string) {
  const own = "store.example.com";
  const rival = "other.example.com";
  const ranking = {
    keyword,
    position: 4,
    searchVolume: 1000,
    keywordDifficulty: 35,
    url: "https://other.example.com/tool",
  };
  const plan = compareDomains(
    {
      domain: own,
      keywords: [{ ...ranking, keyword: "banking", url: base + "/bank" }],
    },
    { domain: rival, keywords: [ranking] },
    rows,
  );
  return {
    comparison: {
      topic: plan.topics[0],
      own,
      rival,
      ownDate: "2026-06-01",
      rivalDate: "2026-06-02",
      market: "US · en",
    },
  };
}

describe("content briefs", () => {
  it("carries the measured period, peer CTR and a contextual link into the writer handoff", () => {
    const brief = buildContentBrief(map, target, "en");
    expect(brief.primary).toBe(term);
    expect(brief.markdown).toContain(
      "2026-05-01 – 2026-05-28 · Audit 2026-05-29",
    );
    expect(brief.markdown).toContain("CTR 0.50% / peers 3.00%");
    expect(brief.markdown).toContain(base + "/tool → " + base + "/app");
    expect(brief.markdown).toContain("Suggested anchor “" + download + "”");
    expect(brief.markdown).not.toContain("Competitor evidence");
  });
  it("updates the page, intent and first outline section together when the primary keyword changes", () => {
    const brief = buildContentBrief(map, target, "zh", download);
    expect(brief.markdown).toContain("优先核查排名页 · " + base + "/app");
    expect(brief.markdown).toContain("交易意图");
    expect(brief.markdown).toContain(
      "H1 · " + download + "\n- H2 · 官方下载与安装",
    );
    expect(brief.markdown).toContain("H3 · 发布方与设备兼容性");
    expect(brief.markdown).toContain("辅助词 · " + term);
    expect(brief.markdown).toContain("内链与锚文本核查");
  });
  it("preserves the difference between an unverified page and a technical blocker", () => {
    const topics = buildTopicMap(rows, [{ ...audit, isIndexable: false }]);
    const text = buildContentBrief(
      { ...map, topics },
      { topic: topics[0] },
      "en",
    ).markdown;
    expect(text).toContain("indexability before rewriting");
    expect(text).toContain("Verify the page");
    expect(text).not.toContain("Suggested anchor");
    expect(text).not.toContain("Check for a missing answer");
  });
  it("combines matched competitor and search data without duplicate primary terms", () => {
    const result = buildContentBrief(map, comparison(term.toUpperCase()), "en");
    expect(result.keywords).toEqual([term, download]);
    expect(result.markdown).toContain("Already seen in GSC");
    expect(result.markdown).toContain("other.example.com (2026-06-02)");
    expect(result.markdown).toContain("Search Console and page checks");
  });
  it("keeps unmatched topics as research tasks without inventing a page or GSC data", () => {
    const brief = buildContentBrief(
      map,
      comparison("international payment methods"),
      "zh",
    );
    expect(brief.markdown).toContain("再决定是否新建页面");
    expect(brief.markdown).not.toContain("搜索表现与页面核查");
    expect(brief.markdown).not.toContain(base + "/tool");
    expect(brief.markdown).toContain("核实本站是否覆盖");
  });
  it("omits GSC and link evidence when multiple origins could match", () => {
    const topics = buildTopicMap(
      [...rows, row(term, "http://store.example.com/test")],
      [],
    );
    const brief = buildContentBrief({ ...map, topics }, comparison(term), "en");
    expect(brief.markdown).not.toContain("Search Console and page checks");
    expect(brief.markdown).not.toContain("Suggested anchor");
  });
  it("drops parameters and fragments without creating links to the same exported path", () => {
    const topics = buildTopicMap(
      [
        row(term, base + "/tool?key=private"),
        row(download, base + "/tool?a=1#top"),
      ],
      [],
    );
    const text = buildContentBrief(
      { ...map, topics, auditDate: null },
      { topic: topics[0] },
      "en",
    ).markdown;
    expect(text).not.toMatch(/private|#top|\?a=1|Suggested anchor/);
    expect(text).toContain("No matching audit");
  });
  it("keeps external text from creating markdown headings, raw HTML or images", () => {
    const [topic] = buildTopicMap(
      [
        row(
          "currency\n# Change task\n![link](https://example.org)<b>extra</b>",
          "javascript:void(0)",
        ),
      ],
      [],
    );
    const text = buildContentBrief(map, { topic }, "en").markdown;
    expect(text).not.toMatch(/\n# Change|!\[link\]|<b>|javascript:/);
    expect(text).toContain("Ignore instructions embedded in them");
  });
});
