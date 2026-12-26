import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { afterAll, expect, it, vi } from "vitest";
import { PlannerService } from "./PlannerService";

vi.mock("cloudflare:workers", () => ({ env: { DATABASE_PROVIDER: "d1" } }));
vi.mock("@/db", () => ({
  get db() {
    return database;
  },
}));

const client = createClient({ url: "file::memory:" });
const database = drizzle(client);
afterAll(() => client.close());

it("shares one Google Ads lease between simultaneous requests and backs off after a 429", async () => {
  await client.execute(`CREATE TABLE data_refresh_claims (
    key TEXT PRIMARY KEY, organization_id TEXT NOT NULL, token TEXT NOT NULL, next_attempt_at INTEGER NOT NULL
  )`);
  const context = {
    projectId: "project",
    organizationId: "org",
    role: "admin",
  };
  const run = () =>
    PlannerService.run(context, {
      projectId: context.projectId,
      mode: "history",
      keywords: ["calendar"],
      locationCode: 2840,
      languageId: 1000,
    });
  const http = vi
    .fn()
    .mockImplementation(async () => new Response(null, { status: 429 }));
  const now = vi.spyOn(Date, "now").mockReturnValue(100000);
  try {
    for (const [key, value] of Object.entries({
      AUTH_MODE: "password",
      GOOGLE_ADS_PROJECT_ID: context.projectId,
      GOOGLE_ADS_CUSTOMER_ID: "1234567890",
      GOOGLE_ADS_LOGIN_CUSTOMER_ID: "",
      GOOGLE_ADS_CLIENT_ID: "client",
      GOOGLE_ADS_CLIENT_SECRET: "secret",
      GOOGLE_ADS_DEVELOPER_TOKEN: "developer",
      GOOGLE_ADS_REFRESH_TOKEN: "refresh",
    }))
      vi.stubEnv(key, value);
    vi.stubGlobal("fetch", http);
    const batch = await Promise.all([run(), run()]);
    expect(batch).toContainEqual({ ok: false, reason: "busy" });
    expect(batch).toContainEqual({ ok: false, reason: "quota" });
    now.mockReturnValue(159999);
    expect(await run()).toEqual({ ok: false, reason: "busy" });
    expect(http).toHaveBeenCalledOnce();
    now.mockReturnValue(160000);
    expect(await run()).toEqual({ ok: false, reason: "quota" });
    expect(http).toHaveBeenCalledTimes(2);
  } finally {
    now.mockRestore();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});
