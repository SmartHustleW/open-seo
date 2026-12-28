import { describe, it, expect } from "vitest";
import { compareDomains } from "@/shared/editorial/compareDomains";
import { organicSnapshot, readOutline } from "./rankingEvidence";

const own = "shop.example.com";
const rival = "rival.example.com";
const rank = (
  keyword: string,
  position: number | null,
  url: string | null = null,
) => ({
  keyword,
  position,
  url,
  searchVolume: null,
  keywordDifficulty: null,
});
const baseline = {
  domain: own,
  keywords: [rank("Currency converter", 12), rank("transfer fees", 3)],
};
const gsc = {
  query: "best currency converter",
  topic: "best currency converter",
  page: "https://shop.example.com/tool",
};

describe("competitor topic comparison", () => {
  it("uses the best position for each normalized query and counts ties as shared", () => {
    const result = compareDomains(
      baseline,
      {
        domain: rival,
        keywords: [
          rank(" currency  converter ", 17),
          rank("Ｃurrency converter", 2),
          rank("transfer fees", 3),
        ],
      },
      [],
    );
    expect(result).toMatchObject({ shared: 2, behind: 1, check: 0 });
    expect(result.topics[0].items[0]).toMatchObject({
      ownRank: 12,
      rivalRank: 2,
      status: "Behind",
    });
  });
  it("uses GSC to suppress a false gap and adds related queries to the mapped topic", () => {
    const plan = compareDomains(
      baseline,
      {
        domain: rival,
        keywords: [
          rank("best currency converter", 2),
          rank("currency converter download", 7),
        ],
      },
      [gsc],
    );
    expect(plan.check).toBe(1);
    expect(plan.topics[0]).toMatchObject({
      name: gsc.topic,
      mapped: true,
      own: 1,
      rival: 2,
      review: 1,
    });
    expect(plan.topics[0].items).toContainEqual(
      expect.objectContaining({ status: "Seen in GSC", gscUrl: gsc.page }),
    );
  });
  it("keeps other GSC sites and unsafe or unrelated ranking links out", () => {
    const plan = compareDomains(
      baseline,
      {
        domain: rival,
        keywords: [
          rank(gsc.query, 3, "javascript:alert(1)"),
          rank("referrals", 1, "https://other.example.com/"),
        ],
      },
      [{ ...gsc, page: "https://other.example.com/tool" }],
    );
    expect(plan.check).toBe(2);
    expect(
      plan.topics.every(
        (topic) =>
          !topic.mapped &&
          topic.items.every((row) => !row.gscUrl && !row.rivalUrl),
      ),
    ).toBe(true);
  });
  it("does not infer gaps from an absent baseline or missing rank", () => {
    for (const keywords of [[], [rank("term", null)]]) {
      const plan = compareDomains(
        { domain: own, keywords },
        { domain: rival, keywords: [rank("rival", 1)] },
        [],
      );
      expect(plan).toMatchObject({ check: 0, hasBaseline: false });
    }
    const plan = compareDomains(
      baseline,
      { domain: rival, keywords: [rank("t", null), rank("u", 0)] },
      [],
    );
    expect(plan.check).toBe(0);
  });
  it("groups new Chinese terms without merging unrelated terms on unknown pages", () => {
    const result = compareDomains(
      baseline,
      {
        domain: rival,
        keywords: [
          rank("汇率转换下载", 1),
          rank("最佳汇率转换", 3),
          rank("bank offers", 2),
          rank("bank", 2),
        ],
      },
      [],
    );
    expect(result.topics[0]).toMatchObject({
      mapped: false,
      review: 2,
      rival: 2,
    });
    expect(
      result.topics.filter((topic) => topic.name.startsWith("bank")),
    ).toHaveLength(2);
  });
});

describe("ranking evidence", () => {
  it("limits cached results to ten and excludes unusable links before measuring concentration", () => {
    const rows = Array.from({ length: 100 }, (_, i) => ({
      rank: i + 1,
      title: "Example",
      referringDomains: null,
      url:
        i === 0
          ? "javascript:void(0)"
          : i < 4
            ? "https://www.example.com/" + i
            : "https://rival.example.com/" + i,
    }));
    const snapshot = organicSnapshot(rows);
    expect(snapshot.items).toHaveLength(9);
    expect(snapshot).toMatchObject({ hosts: 2, mostSlots: 6 });
  });
  it("extracts readable headings without including scripts, navigation or templates", async () => {
    expect(
      await readOutline(
        '<title>Rates &amp; fees</title><nav><h2>Ad</h2></nav><script>"<h1>Ignore</h1>"</script><h1>Compare <em>rates</em></h1><h2>Fees</h2><template><h3>Skip</h3></template><h3>Example</h3>',
      ),
    ).toEqual([
      { level: "TITLE", text: "Rates & fees" },
      { level: "H1", text: "Compare rates" },
      { level: "H2", text: "Fees" },
      { level: "H3", text: "Example" },
    ]);
  });
  it("bounds the length and number of outline entries", async () => {
    const outline = await readOutline(
      ("<h2>" + "a".repeat(1000) + "</h2>").repeat(100),
    );
    expect(outline).toHaveLength(60);
    expect(outline[0].text).toHaveLength(220);
  });
});
