import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getPublicationImpact } from "./publicationImpact";
import type { z } from "zod";
import type { GscPerformanceInput } from "@/server/features/gsc/searchAnalytics";
const { getPerformance } = vi.hoisted(() => ({
  getPerformance:
    vi.fn<
      (
        input: GscPerformanceInput,
      ) => Promise<{ siteUrl?: string; rows: unknown[] }>
    >(),
}));
vi.mock("@/server/features/gsc/services/GscService", () => ({
  GscService: { getPerformance },
  GscNotConnectedError: class extends Error {},
  isExpectedGrantFailure: () => false,
}));
vi.mock("@/serverFunctions/middleware", () => ({ requireProjectContext: [] }));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    middleware: () => ({
      validator: (schema: z.ZodType) => ({
        handler:
          (
            handler: (input: {
              data: unknown;
              context: { projectId: string };
            }) => unknown,
          ) =>
          ({ data }: { data: unknown }) =>
            handler({
              data: schema.parse(data),
              context: { projectId: "authorized-project" },
            }),
      }),
    }),
  }),
}));

function row(
  day: string,
  clicks: number,
  impressions: number,
  position: number,
) {
  return { keys: [day], clicks, impressions, position };
}

const site = "https://example.com/";
const publication = {
  projectId: "authorized-project",
  property: site,
  page: "https://example.com/guide?lang=en",
  date: "2026-07-01",
};
const check = (date: string) =>
  getPublicationImpact({ data: { ...publication, date } });
describe("publication impact", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date("2026-09-15T20:00:00Z") });
    getPerformance.mockResolvedValue({ siteUrl: site, rows: [] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("uses a single exact-page request, excluding launch day and weighting position by impressions", async () => {
    getPerformance.mockResolvedValue({
      siteUrl: publication.property,
      rows: [
        row("2026-07-29", 4, 40, 12),
        row("2026-06-03", 3, 30, 10),
        row("2026-07-01", 100, 1000, 1),
        row("2026-06-30", 2, 70, 5),
        row("2026-07-02", 6, 60, 7),
        row("2026-07-30", 100, 1000, 1),
      ],
    });
    const result = await getPublicationImpact({ data: publication });
    expect(getPerformance).toHaveBeenCalledExactlyOnceWith({
      projectId: "authorized-project",
      type: "web",
      scope: "overall",
      dimensions: ["date"],
      startDate: "2026-06-03",
      endDate: "2026-07-29",
      rowLimit: 57,
      dataState: "final",
      filters: [
        { dimension: "page", operator: "equals", expression: publication.page },
      ],
    });
    expect(result).toMatchObject({
      connected: true,
      before: {
        startDate: "2026-06-03",
        endDate: "2026-06-30",
        reportedDays: 2,
        totals: { clicks: 5, impressions: 100, ctr: 0.05, position: 6.5 },
      },
      after: {
        startDate: "2026-07-02",
        endDate: "2026-07-29",
        reportedDays: 2,
        totals: { clicks: 10, impressions: 100, ctr: 0.1, position: 9 },
      },
    });
  });

  it("does not substitute zero clicks for missing days", async () => {
    const result = await getPublicationImpact({ data: publication });
    expect(result).toMatchObject({ before: { reportedDays: 0, totals: null } });
  });

  it("waits through the reporting lag and skips expired windows without calling Google", async () => {
    await expect(check("2026-08-16")).resolves.toEqual({
      status: "waiting",
      readyOn: "2026-09-16",
    });
    await expect(check("2025-01-01")).resolves.toEqual({ status: "expired" });
    expect(getPerformance).not.toHaveBeenCalled();
    await expect(check("2026-08-15")).resolves.toHaveProperty(
      "connected",
      true,
    );
  });

  it("rejects an unrelated URL and a changed Search Console property", async () => {
    const other = { ...publication, page: "https://other.example.com/" };
    expect(() => getPublicationImpact({ data: other })).toThrow();
    expect(getPerformance).not.toHaveBeenCalled();
    const siteUrl = "sc-domain:example.com";
    getPerformance.mockResolvedValue({ siteUrl, rows: [] });
    const result = getPublicationImpact({ data: publication });
    await expect(result).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });
});
