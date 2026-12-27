import { expect, it, vi, beforeEach } from "vitest";
import { GscNotConnectedError } from "@/server/lib/gscErrors";
import { emdashReport } from "./emdashReport";
const { getConnection, getPerformance, readEmdash, listOpportunityMetrics } =
  vi.hoisted(() => ({
    getConnection: vi.fn(),
    getPerformance: vi.fn(),
    readEmdash: vi.fn(),
    listOpportunityMetrics: vi.fn(),
  }));
vi.mock("@/server/features/gsc/services/GscService", () => ({
  GscService: { getConnection, getPerformance },
  GscNotConnectedError,
  isExpectedGrantFailure: () => false,
}));
vi.mock("./emdashRead", () => ({ readEmdash }));
vi.mock("../repositories/opportunityMetrics", () => ({
  listOpportunityMetrics,
}));
const ctx = {
  projectId: "site",
  role: "owner",
  organizationId: "org",
  project: { locationCode: 2840, languageCode: "en" },
};
const siteUrl = "sc-domain:example.com";
const url = "https://example.com/blog/a";
beforeEach(() => {
  readEmdash.mockResolvedValue({
    status: "ready",
    site: "https://cms.example",
    collection: "posts",
    skipped: 0,
    truncated: false,
    articles: [
      {
        id: "a",
        title: "Title",
        url,
        headings: [],
        body: "internal text",
        links: [],
        updatedAt: null,
      },
    ],
  });
  listOpportunityMetrics.mockResolvedValue([
    { keyword: "new page", volume: null },
  ]);
  getConnection.mockResolvedValue({ siteUrl });
});
it("loads consecutive 28-day periods and recent query pairs for the verified property only", async () => {
  const rows = [{ keys: [url], clicks: 6, impressions: 90, position: 5 }];
  getPerformance
    .mockResolvedValueOnce({ rows, siteUrl })
    .mockResolvedValueOnce({ rows: [], siteUrl })
    .mockResolvedValueOnce({
      rows: [{ ...rows[0], keys: ["term", url] }],
      siteUrl,
    });
  const report = await emdashReport(ctx);
  expect(report).toMatchObject({
    status: "ready",
    gsc: { status: "ready" },
    pages: [
      { recent: { clicks: 6 }, prior: null, queries: [{ query: "term" }] },
    ],
    gaps: [{ keyword: "new page" }],
  });
  expect(JSON.stringify(report)).not.toContain("internal text");
  expect(listOpportunityMetrics).toHaveBeenCalledWith({
    projectId: ctx.projectId,
    ...ctx.project,
  });
  expect(getPerformance).toHaveBeenCalledTimes(3);
  expect(getPerformance).toHaveBeenNthCalledWith(
    3,
    expect.objectContaining({
      dimensions: ["query", "page"],
      rowLimit: 5000,
      projectId: "site",
      dataState: "final",
    }),
  );
  if (report.status !== "ready") throw new Error();
  const { range, previousRange } = report.gsc;
  expect(Date.parse(range.endDate) - Date.parse(range.startDate)).toBe(
    27 * 86400000,
  );
  expect(Date.parse(range.startDate) - Date.parse(previousRange.endDate)).toBe(
    86400000,
  );
});
it("skips unconnected or unrelated properties and retains pages on keyword read failure", async () => {
  getConnection
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce({ siteUrl: "https://other.example/" });
  listOpportunityMetrics.mockRejectedValueOnce(new Error());
  expect(await emdashReport(ctx)).toMatchObject({
    saved: null,
    gsc: { status: "disconnected" },
    pages: [{ recent: null }],
  });
  expect(await emdashReport(ctx)).toMatchObject({ gsc: { status: "outside" } });
  expect(getPerformance).not.toHaveBeenCalled();
});
it("drops results if a property changed during the read", async () => {
  getPerformance.mockResolvedValue({
    siteUrl: "sc-domain:other.example",
    rows: [],
  });
  expect(await emdashReport(ctx)).toMatchObject({
    gsc: { status: "unavailable" },
  });
});
it("stops before requesting any project data if the CMS is disabled", async () => {
  readEmdash.mockResolvedValueOnce({ status: "disabled" });
  expect(await emdashReport(ctx)).toEqual({ status: "disabled" });
  expect(getConnection).not.toHaveBeenCalled();
  expect(listOpportunityMetrics).not.toHaveBeenCalled();
});
