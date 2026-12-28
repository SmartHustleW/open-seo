import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { articleImpact } from "./articleImpact";
const { getConnection, getPerformance } = vi.hoisted(() => ({
  getConnection: vi.fn(),
  getPerformance: vi.fn(),
}));
vi.mock("@/server/features/gsc/services/GscService", () => ({
  GscService: { getConnection, getPerformance },
  GscNotConnectedError: class extends Error {},
  isExpectedGrantFailure: () => false,
}));
const page = "https://example.com/lesson";
const date = "2026-01-01";
const siteUrl = "sc-domain:example.com";
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-04-05T15:00:00Z"));
  getConnection.mockResolvedValue({ siteUrl });
});
afterEach(() => {
  vi.useRealTimers();
});
it("compares all checkpoints with a single exact URL request, skipping publication day", async () => {
  const rows = Array.from({ length: 181 }, (_, i) => ({
    keys: [
      new Date(Date.parse(date) + (i - 90) * 86400000)
        .toISOString()
        .slice(0, 10),
    ],
    clicks: i === 90 ? 900 : i < 90 ? 5 : 2,
    impressions: 100,
    position: 4,
  }));
  getPerformance.mockResolvedValueOnce({
    siteUrl,
    request: { startDate: "2025-10-03" },
    rows,
  });
  const data = await articleImpact("project", page, date);
  expect(getPerformance).toHaveBeenCalledExactlyOnceWith({
    projectId: "project",
    type: "web",
    scope: "overall",
    dimensions: ["date"],
    dataState: "final",
    startDate: "2025-10-03",
    endDate: "2026-04-01",
    rowLimit: 181,
    filters: [{ dimension: "page", operator: "equals", expression: page }],
  });
  expect(data.status).toBe("ok");
  if (data.status !== "ok") throw new Error("Expected report");
  expect(data.periods.map((w) => w.report?.after.totals?.clicks)).toEqual([
    14, 56, 180,
  ]);
  expect(data.periods[0].report?.before.totals?.clicks).toBe(35);
  expect(data.periods[0].report?.advice).toMatch(/fell/);
});
it("waits for completed windows using Pacific calendar days", async () => {
  vi.setSystemTime(new Date("2026-01-11T05:00:00Z"));
  const data = await articleImpact("project", page, date);
  expect(data.status === "ok" && data.periods[0]).toMatchObject({
    readyOn: "2026-01-11",
    report: null,
  });
  expect(getPerformance).not.toHaveBeenCalled();
});
it("checks property scope and reporting history before querying", async () => {
  expect(
    await articleImpact("project", "https://otherexample.com/a", date),
  ).toEqual({ status: "outside" });
  const data = await articleImpact("project", page, "2020-01-01");
  expect(data.status === "ok" && data.periods.every((w) => w.expired)).toBe(
    true,
  );
  expect(getPerformance).not.toHaveBeenCalled();
});
it("leaves absent observations unknown and flags property changes", async () => {
  getPerformance.mockResolvedValueOnce({
    siteUrl,
    request: { startDate: "2025-10-03" },
    rows: [],
  });
  const data = await articleImpact("project", page, date);
  expect(
    data.status === "ok" && data.periods[1].report?.after.totals,
  ).toBeNull();
  getPerformance.mockResolvedValueOnce({
    siteUrl: "sc-domain:other.com",
    rows: [],
  });
  expect(await articleImpact("project", page, date)).toEqual({
    status: "changed",
  });
});
