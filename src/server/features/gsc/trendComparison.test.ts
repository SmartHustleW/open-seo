import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GscNotConnectedError } from "@/server/lib/gscErrors";
import { compareSearchConsole, trendComparisonSchema } from "./trendComparison";

const { getPerformance } = vi.hoisted(() => ({ getPerformance: vi.fn() }));
vi.mock("./services/GscService", () => ({
  GscService: { getPerformance },
  GscNotConnectedError,
  isExpectedGrantFailure: () => false,
}));
const request = trendComparisonSchema.parse({
  projectId: "p",
  query: "coffee",
  country: "USA",
  startDate: "2025-10-01",
  splitDate: "2025-11-01",
  endExclusive: "2025-12-01",
});
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-15T00:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});
it("uses one final web query with exact market filters, a non-overlapping boundary and explicit coverage", async () => {
  getPerformance.mockResolvedValueOnce({
    rows: [
      { keys: ["2025-11-01"], clicks: 3, impressions: 40 },
      { keys: ["2025-10-31"], clicks: 0, impressions: 9 },
      { keys: ["2025-12-01"], clicks: 4, impressions: 50 },
    ],
  });
  expect(await compareSearchConsole(request)).toEqual({
    status: "ready",
    before: { clicks: 0, impressions: 9, days: 31, reported: 1 },
    after: { clicks: 3, impressions: 40, days: 30, reported: 1 },
  });
  expect(getPerformance).toHaveBeenCalledExactlyOnceWith({
    projectId: "p",
    type: "web",
    dataState: "final",
    dimensions: ["date"],
    startDate: "2025-10-01",
    endDate: "2025-11-30",
    rowLimit: 186,
    filters: [
      { dimension: "query", operator: "equals", expression: "coffee" },
      { dimension: "country", operator: "equals", expression: "usa" },
    ],
  });
});
it("distinguishes a missing query from a measured zero", async () => {
  getPerformance.mockResolvedValueOnce({ rows: [] });
  expect(
    await compareSearchConsole({ ...request, country: undefined }),
  ).toMatchObject({ before: { clicks: null, impressions: null, reported: 0 } });
});
it("refuses truncated comparisons outside Search Console retention", async () => {
  expect(
    await compareSearchConsole({ ...request, startDate: "2022-01-01" }),
  ).toEqual({ status: "outside" });
  expect(getPerformance).not.toHaveBeenCalled();
});
it("leaves the imported timeline usable without a connection", async () => {
  getPerformance.mockRejectedValueOnce(new GscNotConnectedError("p"));
  expect(await compareSearchConsole(request)).toEqual({
    status: "disconnected",
  });
});
