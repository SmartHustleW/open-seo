import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { adsPlanSchema, type AdsPlan } from "@/shared/google-ads-planner";
import { PlannerService } from "./PlannerService";

const { claim, finish } = vi.hoisted(() => ({
  claim: vi.fn(),
  finish: vi.fn(),
}));
vi.mock(
  "@/server/features/dashboard/repositories/DataRefreshClaimRepository",
  () => ({
    DataRefreshClaimRepository: { claim, finish },
  }),
);
vi.mock("cloudflare:workers", () => ({ env: {} }));
const context = { role: "owner", organizationId: "org", projectId: "project" };
const request: AdsPlan = {
  projectId: "project",
  locationCode: 2840,
  languageId: 1000,
  mode: "ideas",
  keywords: [" calendar ", "calendar"],
};
const http = vi.fn<typeof fetch>();
const config = {
  AUTH_MODE: "password",
  GOOGLE_ADS_PROJECT_ID: "project",
  GOOGLE_ADS_CUSTOMER_ID: "1234567890",
  GOOGLE_ADS_LOGIN_CUSTOMER_ID: "2345678901",
  GOOGLE_ADS_DEVELOPER_TOKEN: "developer-test",
  GOOGLE_ADS_REFRESH_TOKEN: "refresh-test",
  GOOGLE_ADS_CLIENT_ID: "client-test",
  GOOGLE_ADS_CLIENT_SECRET: "secret-test",
};
beforeEach(() => {
  for (const [key, value] of Object.entries(config)) vi.stubEnv(key, value);
  vi.stubGlobal("fetch", http);
  claim.mockResolvedValue("lease");
  finish.mockResolvedValue(undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function authorization() {
  http
    .mockResolvedValueOnce(Response.json({ access_token: "access-test" }))
    .mockResolvedValueOnce(
      Response.json({ results: [{ customer: { currencyCode: "EUR" } }] }),
    );
}

it.each([{ role: "member" }, { projectId: "other" }])(
  "does not expose an operator grant outside its project and role",
  async (override) => {
    const other = { ...context, ...override };
    expect(await PlannerService.available(other)).toBe(false);
    expect(
      await PlannerService.run(other, {
        ...request,
        projectId: other.projectId,
      }),
    ).toEqual({ ok: false, reason: "disabled" });
    expect(claim).not.toHaveBeenCalled();
    expect(http).not.toHaveBeenCalled();
  },
);

it.each([
  ["AUTH_MODE", "hosted"],
  ["AUTH_MODE", "local_noauth"],
  ["GOOGLE_ADS_DEVELOPER_TOKEN", ""],
  ["GOOGLE_ADS_CUSTOMER_ID", "123-456-7890"],
])("disables unconfigured or unsupported deployments", async (key, value) => {
  vi.stubEnv(key, value);
  expect(await PlannerService.available(context)).toBe(false);
  expect(http).not.toHaveBeenCalled();
});

it("blocks concurrent requests before OAuth", async () => {
  claim.mockResolvedValueOnce(null);
  expect(await PlannerService.run(context, request)).toEqual({
    ok: false,
    reason: "busy",
  });
  expect(http).not.toHaveBeenCalled();
  expect(finish).not.toHaveBeenCalled();
});

it("uses a single page, client currency and manager identity, with no private response fields", async () => {
  authorization();
  http.mockResolvedValueOnce(
    Response.json({
      nextPageToken: "private",
      results: [
        {
          text: "team calendar",
          closeVariants: ["team calendars"],
          keywordIdeaMetrics: {
            avgMonthlySearches: "200",
            competition: "LOW",
            competitionIndex: "0",
            lowTopOfPageBidMicros: "1200000",
            highTopOfPageBidMicros: "3400000",
            monthlySearchVolumes: [
              { year: "2026", month: "MARCH", monthlySearches: "100" },
              { year: "2025", month: "OCTOBER", monthlySearches: "100" },
              { year: "2025", month: "NOVEMBER", monthlySearches: "100" },
              { year: "2025", month: "DECEMBER", monthlySearches: "100" },
              { year: "2026", month: "JANUARY", monthlySearches: "90" },
              { year: "2026", month: "FEBRUARY", monthlySearches: "200" },
            ],
          },
        },
      ],
    }),
  );
  const result = await PlannerService.run(context, request);
  expect(result).toMatchObject({
    ok: true,
    source: "google_ads_api",
    currency: "EUR",
    hasMore: true,
    rows: [
      {
        keyword: "team calendar",
        closeVariants: ["team calendars"],
        averageMonthlySearches: 200,
        adCompetitionIndex: 0,
        changePercent: 30,
        bidLow: 1.2,
        bidHigh: 3.4,
      },
    ],
  });
  if (result.ok)
    expect(result.rows[0].monthly[0]).toEqual({ date: "2025-10", volume: 100 });
  expect(http).toHaveBeenCalledTimes(3);
  expect(http.mock.calls[0][0]).toBe("https://oauth2.googleapis.com/token");
  expect(http.mock.calls[0][1]?.body).toContain("refresh_token=refresh-test");
  expect(http.mock.calls[1][1]?.body).toContain(
    "SELECT customer.currency_code FROM customer LIMIT 1",
  );
  const [url, options] = http.mock.calls[2];
  expect(url).toBe(
    "https://googleads.googleapis.com/v26/customers/1234567890:generateKeywordIdeas",
  );
  expect(options?.headers).toMatchObject({
    "developer-token": "developer-test",
    Authorization: "Bearer access-test",
    "login-customer-id": "2345678901",
  });
  if (typeof options?.body !== "string")
    throw new Error("Missing request body");
  expect(JSON.parse(options.body)).toEqual({
    geoTargetConstants: ["geoTargetConstants/2840"],
    language: "languageConstants/1000",
    keywordPlanNetwork: "GOOGLE_SEARCH",
    includeAdultKeywords: false,
    pageSize: 100,
    keywordSeed: { keywords: ["calendar"] },
  });
  expect(JSON.stringify(result)).not.toMatch(
    /private|test|1234567890|keywordDifficulty/,
  );
  expect(finish).toHaveBeenCalledWith("ads-planner:org", "lease", 15000);
});

it("preserves zero and missing values and never interpolates a skipped month", async () => {
  vi.stubEnv("GOOGLE_ADS_LOGIN_CUSTOMER_ID", "");
  authorization();
  http.mockResolvedValueOnce(
    Response.json({
      results: [
        {
          text: "calendar",
          keywordMetrics: {
            avgMonthlySearches: "0",
            monthlySearchVolumes: [
              "JANUARY",
              "FEBRUARY",
              "MARCH",
              "MAY",
              "JUNE",
              "JULY",
            ].map((month) => ({ month, year: "2025", monthlySearches: "20" })),
          },
        },
        { text: "no stats" },
      ],
    }),
  );
  const result = await PlannerService.run(context, {
    ...request,
    mode: "history",
    keywords: ["calendar", "no stats"],
  });
  expect(result).toMatchObject({
    rows: [
      { averageMonthlySearches: 0, changePercent: null },
      { averageMonthlySearches: null, bidLow: null, adCompetitionIndex: null },
    ],
  });
  const [url, opts] = http.mock.calls[2];
  expect(url).toMatch(/:generateKeywordHistoricalMetrics$/);
  expect(opts?.headers).not.toHaveProperty("login-customer-id");
  if (typeof opts?.body !== "string") throw new Error("Missing request body");
  const body: unknown = JSON.parse(opts.body);
  expect(body).toMatchObject({ keywords: ["calendar", "no stats"] });
  expect(body).not.toHaveProperty("keywordSeed");
});

it("backs off after quota refusal without retrying or returning the provider body", async () => {
  authorization();
  http.mockResolvedValueOnce(new Response("private", { status: 429 }));
  expect(await PlannerService.run(context, request)).toEqual({
    ok: false,
    reason: "quota",
  });
  expect(http).toHaveBeenCalledTimes(3);
  expect(finish).toHaveBeenCalledWith("ads-planner:org", "lease", 60000);
});
it("stops before any Ads query on a stale refresh token", async () => {
  http.mockResolvedValueOnce(new Response("private", { status: 400 }));
  expect(await PlannerService.run(context, request)).toEqual({
    ok: false,
    reason: "authorization",
  });
  expect(http).toHaveBeenCalledTimes(1);
});
it("rejects injected credentials and excessive seed lists", () => {
  expect(
    adsPlanSchema.safeParse({ ...request, customerId: "1234567890" }).success,
  ).toBe(false);
  expect(
    adsPlanSchema.safeParse({ ...request, keywords: Array(21).fill("x") })
      .success,
  ).toBe(false);
  expect(
    adsPlanSchema.safeParse({
      ...request,
      mode: "history",
      keywords: Array(101).fill("x"),
    }).success,
  ).toBe(false);
});
