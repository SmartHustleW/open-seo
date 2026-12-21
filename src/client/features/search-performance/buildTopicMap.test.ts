import { describe, expect, it } from "vitest";
import { buildTopicMap } from "@/shared/editorial/buildTopicMap";

const url = "https://example.test/convert";
const app = "https://example.test/app";
const query = (text: string, page = url, impressions = 100) => ({
  query: text,
  page,
  topic: "best currency converter",
  impressions,
  priority: 60,
  clicks: 1,
  position: 10,
  peerCtr: null,
  lowCtr: false,
});
const audit = (page: string, title: string | null) => ({
  url: page,
  title,
  statusCode: 200,
  fetchClass: "ok",
  isIndexable: true,
  metaDescription: null,
});

describe("GSC topic map", () => {
  it("separates evidence for the entity from evidence for each requested attribute", () => {
    const [topic] = buildTopicMap(
      [query("best currency converter"), query("currency converter guide")],
      [audit(url, "Best Currency Converter")],
    );
    expect(topic.entity).toBe("currency converter");
    expect(topic.branches.map((row) => [row.attribute, row.status])).toEqual([
      ["Comparison", "Metadata match"],
      ["Instructions", "Possible gap"],
    ]);
    expect(topic.gaps).toBe(1);
  });

  it("recognizes a Chinese subject in the title and an attribute in the description", () => {
    const [topic] = buildTopicMap(
      [{ ...query("汇率转换教程"), topic: "最佳汇率转换" }],
      [{ ...audit(url, "在线汇率转换"), metaDescription: "这里有操作指南" }],
    );
    expect(topic.entity).toBe("汇率转换");
    expect(topic.branches[0]).toMatchObject({
      attribute: "Instructions",
      status: "Metadata match",
    });
  });

  it("finds a second relevant page before suggesting a gap", () => {
    const [topic] = buildTopicMap(
      [query("currency converter download")],
      [
        audit(url, "Currency converter"),
        audit(app, "Download the currency converter"),
      ],
    );
    expect(topic.branches[0]).toMatchObject({
      status: "Other match",
      alternative: app,
    });
    expect(topic.gaps).toBe(0);
  });

  it("never infers a gap from a missing page, empty metadata or unrelated URL variant", () => {
    const [topic] = buildTopicMap(
      [query("first"), query("second", app), query("third", url + "?lang=en")],
      [audit(app, null), audit(url + "?lang=fr", "Other")],
    );
    expect(topic.branches.every((row) => row.status === "Unverified")).toBe(
      true,
    );
    expect(topic.gaps).toBe(0);
  });

  it("chooses a checked pillar and a single contextual link per destination without self links", () => {
    const [topic] = buildTopicMap(
      [
        query("currency converter", url),
        query("currency converter tutorial", url + "#help"),
        query("currency converter download", app, 500),
        query("currency converter app", app, 400),
      ],
      [audit(url, "Currency converter")],
    );
    expect(topic.pillar).toBe(url);
    expect(Array.from(topic.links)).toEqual([
      [app, "currency converter download"],
    ]);
  });

  it("keeps multi-site GSC properties separate even for identical topics", () => {
    const other = "https://second.example.test/app";
    const topics = buildTopicMap(
      [
        query("currency converter download"),
        query("currency converter", other),
      ],
      [
        audit(url, "Currency converter"),
        audit(other, "Download currency converter"),
      ],
    );
    expect(topics).toHaveLength(2);
    expect(topics[0].gaps).toBe(1);
    expect(topics.every((topic) => topic.links.size === 0)).toBe(true);
  });

  it("keeps unsuitable pages out of both pillar and link suggestions", () => {
    const [topic, invalid] = buildTopicMap(
      [query("a"), query("b", app), query("c", "javascript:alert(1)")],
      [
        { ...audit(url, "a"), isIndexable: false },
        { ...audit(app, "b"), statusCode: 302 },
      ],
    );
    expect(topic.pillar).toBeNull();
    expect(topic.links.size).toBe(0);
    expect(topic.branches.map((r) => r.status)).toEqual([
      "Technical check",
      "Technical check",
    ]);
    expect(invalid.pillar).toBeNull();
    expect(invalid.links.size).toBe(0);
    expect(invalid.branches).toMatchObject([
      { key: null, status: "Unverified" },
    ]);
  });

  it("orders topics by their highest priority, breaking ties by total impressions", () => {
    const topics = buildTopicMap(
      [
        query("currency converter", url, 400),
        { ...query("travel money"), topic: "travel money", priority: 80 },
        { ...query("transfer fees", app, 600), topic: "transfer fees" },
      ],
      [],
    );
    expect(topics.map((topic) => topic.entity)).toEqual([
      "travel money",
      "transfer fees",
      "currency converter",
    ]);
  });

  it("orders potential pillar pages by the number of ranking queries ahead of impressions", () => {
    const [topic] = buildTopicMap(
      [query("A", app, 1000), query("B"), query("C")],
      [],
    );
    expect(topic.pillar).toBe(url);
    expect(topic.impressions).toBe(1200);
  });
});
