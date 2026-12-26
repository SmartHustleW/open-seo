import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { beforeAll, afterAll, expect, it, vi } from "vitest";
import { GscNotConnectedError } from "@/server/lib/gscErrors";
import { opportunitySnapshot } from "./opportunitySnapshot";

vi.mock("cloudflare:workers", () => ({ env: { DATABASE_PROVIDER: "d1" } }));
const client = createClient({ url: "file::memory:" });
const database = drizzle(client);
vi.mock("@/db", () => ({
  get db() {
    return database;
  },
}));
const { getPerformance } = vi.hoisted(() => ({ getPerformance: vi.fn() }));
vi.mock("@/server/features/gsc/services/GscService", () => ({
  GscService: { getPerformance },
  GscNotConnectedError,
  isExpectedGrantFailure: () => false,
}));
beforeAll(async () => {
  await client.executeMultiple(`
 CREATE TABLE saved_keywords(project_id TEXT, location_code INTEGER, language_code TEXT, keyword TEXT, created_at TEXT);
 CREATE TABLE keyword_metrics(project_id TEXT,location_code INTEGER,language_code TEXT,keyword TEXT, search_volume INTEGER,keyword_difficulty INTEGER,intent TEXT,fetched_at TEXT);
 INSERT INTO saved_keywords VALUES ('a',2826,'en','ski','2026-10-02'),('b',2826,'en','secret','2026-10-01'),('a',2826,'en','no metric','2026-10-01'),('a',2840,'en','US','2026-10-03');
 INSERT INTO keyword_metrics VALUES ('a',2826,'en','ski',42,32,NULL,'2026-10-01'),('a',2840,'en','ski',88,77,NULL,NULL),('a',2826,'es','ski',95,44,NULL,NULL),('b',2826,'en','no metric',93,61,NULL,NULL);
 `);
});
afterAll(() => client.close());
const project = {
  id: "a",
  domain: "example.org",
  locationCode: 2826,
  languageCode: "en",
};
it("joins metrics on project, country, language and keyword even without a GSC grant", async () => {
  getPerformance.mockRejectedValueOnce(new GscNotConnectedError("a"));
  const result = await opportunitySnapshot(project);
  expect(result.saved).toMatchObject([
    { keyword: "ski", volume: 42, difficulty: 32 },
    { keyword: "no metric", volume: null, difficulty: null },
  ]);
  expect(result.gsc.status).toBe("disconnected");
});
it("limits web results to the project's country and chooses the best page per query", async () => {
  getPerformance.mockResolvedValueOnce({
    rows: [
      { keys: ["ski", "/other"], position: 12, impressions: 200, clicks: 1 },
      { keys: ["ski", "/guide"], position: 6, impressions: 100, clicks: 3 },
    ],
  });
  const { gsc } = await opportunitySnapshot(project);
  expect(getPerformance).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      projectId: "a",
      dimensions: ["query", "page"],
      dataState: "final",
      type: "web",
      filters: [
        { dimension: "country", operator: "equals", expression: "gbr" },
      ],
    }),
  );
  expect(gsc.rows).toMatchObject([
    { query: "ski", page: "/guide", impressions: 100 },
  ]);
  expect(Date.parse(gsc.endDate) - Date.parse(gsc.startDate)).toBe(
    27 * 86400000,
  );
});
it("does not fall back to a US sample for unknown locations", async () => {
  expect(
    (await opportunitySnapshot({ ...project, locationCode: 999999 })).gsc
      .status,
  ).toBe("unsupported");
  expect(getPerformance).not.toHaveBeenCalled();
});
it("keeps local data on provider failure without exporting failure details", async () => {
  getPerformance.mockRejectedValueOnce(new Error("provider data"));
  const result = await opportunitySnapshot(project);
  expect(result.gsc.status).toBe("unavailable");
  expect(result.saved.length).toBe(2);
  expect(JSON.stringify(result)).not.toContain("provider data");
});
