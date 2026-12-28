import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { GscNotConnectedError } from "@/server/lib/gscErrors";
import { agentStatus, runEmdashAgent, setAgent } from "./emdashAgent";
import { fullWeeks } from "./emdashDigest";

const mocks = vi.hoisted(() => ({
  store: new Map<string, string>(),
  getConnection: vi.fn(),
  getPerformance: vi.fn(),
  getMembership: vi.fn(),
  getAccessibleProject: vi.fn(),
  claim: vi.fn(),
  finish: vi.fn(),
}));
vi.mock("cloudflare:workers", () => ({
  env: {
    KV: {
      get: async (k: string) => mocks.store.get(k),
      put: async (k: string, v: string) => mocks.store.set(k, v),
      delete: async (k: string) => mocks.store.delete(k),
    },
  },
}));
vi.mock("@/server/auth/repositories/AuthRepository", () => ({
  AuthRepository: mocks,
}));
vi.mock("@/server/features/projects/services/ProjectService", () => ({
  ProjectService: mocks,
}));
vi.mock(
  "@/server/features/dashboard/repositories/DataRefreshClaimRepository",
  () => ({ DataRefreshClaimRepository: mocks }),
);
vi.mock("@/server/features/gsc/services/GscService", () => ({
  GscService: mocks,
  GscNotConnectedError,
  isExpectedGrantFailure: () => false,
}));
vi.mock("../repositories/opportunityMetrics", () => ({
  listOpportunityMetrics: async () => [],
}));

const ctx = {
  projectId: "p",
  userId: "admin",
  role: "owner",
  organizationId: "org",
  project: { locationCode: 2840, languageCode: "en" },
};
const http = vi.fn<typeof fetch>();
const siteUrl = "sc-domain:example.com";
const url = "https://example.com/ski";
function response() {
  const items = ["ski", "other"].map((slug) => ({
    id: slug,
    status: "published",
    type: "posts",
    slug,
    updatedAt: "2024-05-10",
    data: {
      title: slug === "ski" ? "Ski lessons" : "滑雪装备",
      content: [{ _type: "block", children: [{ text: "private body" }] }],
    },
  }));
  return Response.json({ success: true, data: { items } });
}
function period(clicks: number, extra = false) {
  return {
    siteUrl,
    rows: [
      { keys: [url], clicks, impressions: 100 },
      ...(extra
        ? [
            {
              keys: ["https://example.com/other"],
              clicks: 20,
              impressions: 300,
            },
          ]
        : []),
    ],
  };
}
const time = "2026-12-26T14:00:00Z";
function mockDaily() {
  mocks.getPerformance
    .mockResolvedValueOnce(period(12))
    .mockResolvedValueOnce(period(30, true))
    .mockResolvedValueOnce({
      siteUrl,
      rows: [{ keys: ["ski lessons pricing", url], impressions: 90 }],
    });
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(time));
  for (const [key, value] of Object.entries({
    AUTH_MODE: "password",
    OPENSEO_CMS_PROJECT_ID: "p",
    OPENSEO_CMS_PROVIDER: "emdash",
    OPENSEO_CMS_URL: "https://cms.example",
    EMDASH_READ_TOKEN: "secret-read",
    EMDASH_PUBLIC_PATTERN: "https://example.com/{slug}",
  }))
    vi.stubEnv(key, value);
  vi.stubGlobal("fetch", http);
  http.mockImplementation(async () => response());
  mocks.store.clear();
  mocks.getMembership.mockResolvedValue({ role: "owner" });
  mocks.getAccessibleProject.mockResolvedValue(ctx.project);
  mocks.claim.mockResolvedValue("token");
  mocks.finish.mockResolvedValue(undefined);
  mocks.getConnection.mockResolvedValue({ siteUrl });
  mocks.getPerformance.mockResolvedValue(period(6));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("runs only after opt-in, builds bilingual briefs, and reuses the weekly report on subsequent days", async () => {
  await runEmdashAgent();
  expect(http).not.toHaveBeenCalled();
  await setAgent(ctx, true);
  mockDaily();
  mocks.getPerformance
    .mockResolvedValueOnce(period(5))
    .mockResolvedValueOnce(period(12, true));
  await runEmdashAgent();
  await runEmdashAgent();
  expect(http).toHaveBeenCalledTimes(1);
  expect(http.mock.calls[0][1]?.method).toBe("GET");
  const status = await agentStatus(ctx);
  expect(status.daily).toMatchObject({
    date: "2026-12-26",
    pages: 2,
    queued: 2,
    declining: 1,
    briefs: [
      {
        keyword: "ski lessons pricing",
        language: "en",
        priority: 50,
        draft: {
          h1: "Ski lessons",
          outline: [{}, { heading: "Cost and conditions" }],
        },
      },
      { language: "zh", draft: { h1: "滑雪装备" } },
    ],
  });
  expect(status.weekly).toMatchObject({
    range: { startDate: "2026-12-14", endDate: "2026-12-20" },
    matched: 1,
    prior: { clicks: 12 },
    recent: { clicks: 5 },
    losses: [{ url }],
  });
  expect([...mocks.store.values()].join("")).not.toMatch(
    /secret-read|private body/,
  );
  vi.setSystemTime(new Date("2026-12-27T15:00:00Z"));
  mockDaily();
  await runEmdashAgent();
  expect(http).toHaveBeenCalledTimes(2);
  expect(mocks.getPerformance).toHaveBeenCalledTimes(8);
  expect((await agentStatus(ctx)).weekly).toEqual(status.weekly);
  await setAgent(ctx, false);
  expect(mocks.store.size).toBe(0);
});
it("does not admit members or a different project and rechecks the enabling admin before reads", async () => {
  await expect(setAgent({ ...ctx, role: "member" }, true)).rejects.toThrow(
    "FORBIDDEN",
  );
  await expect(agentStatus({ ...ctx, projectId: "other" })).rejects.toThrow(
    "FORBIDDEN",
  );
  await setAgent(ctx, true);
  mocks.getMembership.mockResolvedValueOnce({ role: "member" });
  await runEmdashAgent();
  expect(http).not.toHaveBeenCalled();
  expect((await agentStatus(ctx)).failedAt).toBeTruthy();
});
it("hides results when the GSC property changes", async () => {
  await setAgent(ctx, true);
  await runEmdashAgent();
  expect((await agentStatus(ctx)).daily).not.toBeNull();
  mocks.getConnection.mockResolvedValue({ siteUrl: "sc-domain:other.com" });
  expect(await agentStatus(ctx)).toMatchObject({
    changed: true,
    daily: null,
    weekly: null,
  });
});
it("respects a busy lease and keeps earlier data while backing off after a failed read", async () => {
  await setAgent(ctx, true);
  mocks.claim.mockResolvedValueOnce(null);
  await runEmdashAgent();
  expect(http).not.toHaveBeenCalled();
  await runEmdashAgent();
  vi.setSystemTime(new Date("2026-12-27T14:00:00Z"));
  http.mockResolvedValueOnce(new Response("down", { status: 500 }));
  await runEmdashAgent();
  await runEmdashAgent();
  expect(http).toHaveBeenCalledTimes(2);
  expect((await agentStatus(ctx)).daily?.date).toBe("2026-12-26");
  vi.setSystemTime(new Date("2026-12-27T15:00:01Z"));
  await runEmdashAgent();
  expect((await agentStatus(ctx)).daily?.date).toBe("2026-12-27");
});
it("discards in-flight results after stop", async () => {
  await setAgent(ctx, true);
  http.mockImplementationOnce(async () => {
    await setAgent(ctx, false);
    return response();
  });
  await runEmdashAgent();
  expect(mocks.store.size).toBe(0);
  expect(mocks.finish).toHaveBeenCalledTimes(1);
});
it("does not infer zero clicks when weekly samples have no common pages", async () => {
  await setAgent(ctx, true);
  mockDaily();
  mocks.getPerformance.mockResolvedValueOnce({ siteUrl, rows: [] });
  await runEmdashAgent();
  expect((await agentStatus(ctx)).weekly).toMatchObject({
    matched: 0,
    prior: null,
    recent: null,
    losses: [],
  });
});
it("keeps the daily briefs if the weekly comparison fails", async () => {
  await setAgent(ctx, true);
  mockDaily();
  mocks.getPerformance.mockRejectedValueOnce(new Error("GSC unavailable"));
  await runEmdashAgent();
  expect(await agentStatus(ctx)).toMatchObject({
    daily: { queued: 2 },
    weekFailed: true,
    weekly: null,
  });
});
it("uses Monday to Sunday across the year boundary including a final Sunday", () => {
  expect(fullWeeks("2027-01-03")).toEqual({
    range: { startDate: "2026-12-28", endDate: "2027-01-03" },
    previousRange: { startDate: "2026-12-21", endDate: "2026-12-27" },
  });
});
