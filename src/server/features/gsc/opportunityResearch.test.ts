import { describe, expect, it } from "vitest";
import { buildStrikingDistanceRows } from "./searchPerformanceReport";

function entry(
  query: string,
  impressions = 100,
  clicks = 4,
  position = 7,
  page = query,
) {
  return {
    keys: [query, `https://example.test/${page}`],
    impressions,
    clicks,
    ctr: impressions ? clicks / impressions : 0,
    position,
  };
}

describe("keyword research in GSC opportunities", () => {
  it("compares against the other queries at the same rounded position before limiting the list", () => {
    const peers = Array.from({ length: 5 }, (_, i) =>
      entry("peer " + i, 100, 4, 7.2),
    );
    const others = Array.from({ length: 99 }, (_, i) =>
      entry("other " + i, 500, 1, 9),
    );
    const { rows, hasMore } = buildStrikingDistanceRows([
      entry("target", 1000, 10, 6.9),
      ...others,
      ...peers,
    ]);
    expect(hasMore).toBe(true);
    expect(rows[0]).toMatchObject({
      query: "target",
      ctr: 0.01,
      peerCtr: 0.04,
      gap: 30,
      lowCtr: true,
      priority: 87,
    });
  });

  it.each([
    [99, 5, 100],
    [100, 4, 200],
    [100, 5, 99],
  ])(
    "withholds a baseline when the sample is too small (%i, %i × %i)",
    (n, count, size) => {
      const peers = Array.from({ length: count }, (_, i) =>
        entry("peer " + i, size),
      );
      const { rows } = buildStrikingDistanceRows([
        entry("target", n, 0),
        ...peers,
      ]);
      expect(rows.find((r) => r.query === "target")).toMatchObject({
        peerCtr: null,
        lowCtr: false,
        gap: null,
      });
    },
  );

  it("counts measured zero clicks and caps priority even on very large queries", () => {
    const { rows } = buildStrikingDistanceRows([
      entry("target", 100000, 0, 5),
      ...Array.from({ length: 5 }, (_, i) => entry("peer " + i, 100, 5, 5)),
    ]);
    expect(rows[0]).toMatchObject({
      priority: 100,
      ctr: 0,
      lowCtr: true,
      gap: 5000,
    });
  });

  it("returns only the strongest plausible competing page and keeps the best page's metrics", () => {
    const { rows } = buildStrikingDistanceRows([
      entry("test", 400, 3, 6, "primary"),
      entry("test", 100, 3, 9, "near"),
      entry("test", 140, 6, 8, "second"),
      entry("test", 450, 1, 9.1, "far"),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      clicks: 3,
      impressions: 400,
      page: "https://example.test/primary",
      overlap: {
        page: "https://example.test/second",
        position: 8,
        impressions: 140,
      },
    });
  });

  it("does not flag incidental or tiny secondary pages", () => {
    const { rows } = buildStrikingDistanceRows([
      entry("a", 400),
      entry("a", 99, 1, 7, "minor"),
      entry("b", 80),
      entry("b", 29, 1, 8, "tiny"),
    ]);
    expect(rows.map((r) => r.overlap)).toEqual([null, null]);
  });

  it("keeps the same topic representative if equally visible queries swap order", () => {
    const pair = [
      entry("best currency converter"),
      entry("currency converter guide"),
    ];
    const forward = buildStrikingDistanceRows(pair).rows;
    const backward = buildStrikingDistanceRows([pair[1], pair[0]]).rows;
    expect(forward.map((row) => row.topic)).toEqual(
      backward.map((row) => row.topic),
    );
  });

  it("skips a page with no measured impressions", () => {
    expect(buildStrikingDistanceRows([entry("missing", 0, 0)]).rows).toEqual(
      [],
    );
  });

  it("groups related queries without turning one common word into a topic", () => {
    const { rows } = buildStrikingDistanceRows([
      entry("best currency converter", 800),
      entry("currency converter guide", 500),
      entry("currency exchange rate", 300),
      entry("汇率转换教程", 200),
      entry("最佳汇率转换", 150),
    ]);
    expect(rows.map((r) => r.topic)).toEqual([
      "best currency converter",
      "best currency converter",
      "currency exchange rate",
      "汇率转换教程",
      "汇率转换教程",
    ]);
  });

  it("uses shared landing pages as supporting evidence for shorter phrases", () => {
    const { rows } = buildStrikingDistanceRows([
      entry("mortgage", 800, 4, 7, "calculator"),
      entry("mortgage calculator", 400, 1, 7, "calculator"),
      entry("mortgage rates", 100),
    ]);
    expect(rows.map((r) => r.topic)).toEqual([
      "mortgage",
      "mortgage",
      "mortgage rates",
    ]);
  });

  it.each([
    ["open seo login", "navigational"],
    ["汇率转换教程", "informational"],
    ["BEST currency converters", "commercial"],
    ["购买会员", "transactional"],
    ["currency converter", "unknown"],
  ])("labels %s as %s", (query, intent) => {
    expect(buildStrikingDistanceRows([entry(query)]).rows[0].intent).toBe(
      intent,
    );
  });
});
