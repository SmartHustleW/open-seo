import { z } from "zod";
import { hasOrgPermission } from "@/lib/org-permissions";
import type { EnsuredUserContext } from "@/middleware/ensure-user/types";
import { DataRefreshClaimRepository } from "@/server/features/dashboard/repositories/DataRefreshClaimRepository";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";
import { adsPlanSchema, type AdsPlan } from "@/shared/google-ads-planner";
import { parsePlan } from "./metrics";

type Context = Pick<EnsuredUserContext, "role" | "organizationId"> & {
  projectId: string;
};

const secret = z.string().trim().min(1).regex(/^\S+$/);
const customerId = z
  .string()
  .trim()
  .regex(/^\d{10}$/);
const configSchema = z.object({
  customerId,
  managerId: customerId.optional(),
  developerToken: secret,
  clientId: secret,
  clientSecret: secret,
  refreshToken: secret,
});

async function configuration(context: Context) {
  if (
    !hasOrgPermission(context.role, { integration: ["manage"] }) ||
    (await getOptionalEnvValue("AUTH_MODE")) !== "password" ||
    (await getOptionalEnvValue("GOOGLE_ADS_PROJECT_ID")) !== context.projectId
  )
    return null;
  const result = configSchema.safeParse({
    customerId: await getOptionalEnvValue("GOOGLE_ADS_CUSTOMER_ID"),
    managerId: await getOptionalEnvValue("GOOGLE_ADS_LOGIN_CUSTOMER_ID"),
    developerToken: await getOptionalEnvValue("GOOGLE_ADS_DEVELOPER_TOKEN"),
    clientId: await getOptionalEnvValue("GOOGLE_ADS_CLIENT_ID"),
    clientSecret: await getOptionalEnvValue("GOOGLE_ADS_CLIENT_SECRET"),
    refreshToken: await getOptionalEnvValue("GOOGLE_ADS_REFRESH_TOKEN"),
  });
  return result.success ? result.data : null;
}

type Failure =
  | "disabled"
  | "busy"
  | "quota"
  | "authorization"
  | "invalid"
  | "unavailable";
class PlannerError extends Error {
  constructor(readonly reason: Failure) {
    super(reason);
    this.name = "PlannerError";
  }
}

async function post(
  url: string,
  headers: Record<string, string>,
  body: string,
  oauth = false,
): Promise<unknown> {
  const res = await fetch(url, {
    method: "POST",
    headers,
    body,
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    await res.body?.cancel();
    if (res.status === 429) throw new PlannerError("quota");
    if (
      res.status === 401 ||
      res.status === 403 ||
      (oauth && res.status === 400)
    )
      throw new PlannerError("authorization");
    throw new PlannerError(res.status === 400 ? "invalid" : "unavailable");
  }
  return res.json();
}

const accountSchema = z.object({
  results: z
    .array(
      z.object({
        customer: z.object({ currencyCode: z.string().regex(/^[A-Z]{3}$/) }),
      }),
    )
    .length(1),
});

async function readPlan(config: z.infer<typeof configSchema>, input: AdsPlan) {
  const grant = await post(
    "https://oauth2.googleapis.com/token",
    {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    new URLSearchParams({
      grant_type: "refresh_token",
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: config.refreshToken,
    }).toString(),
    true,
  );
  const token = z.object({ access_token: secret }).parse(grant);
  const headers = {
    "Content-Type": "application/json",
    Authorization: "Bearer " + token.access_token,
    "developer-token": config.developerToken,
    ...(config.managerId ? { "login-customer-id": config.managerId } : {}),
  };
  const base =
    "https://googleads.googleapis.com/v26/customers/" + config.customerId;
  const account = accountSchema.parse(
    await post(
      base + "/googleAds:search",
      headers,
      JSON.stringify({
        query: "SELECT customer.currency_code FROM customer LIMIT 1",
      }),
    ),
  );
  const keywords = [...new Set(input.keywords)];
  const ideas = input.mode === "ideas";
  const method = ideas
    ? ":generateKeywordIdeas"
    : ":generateKeywordHistoricalMetrics";
  const payload = await post(
    base + method,
    headers,
    JSON.stringify({
      language: "languageConstants/" + input.languageId,
      geoTargetConstants: ["geoTargetConstants/" + input.locationCode],
      keywordPlanNetwork: "GOOGLE_SEARCH",
      includeAdultKeywords: false,
      ...(ideas ? { keywordSeed: { keywords }, pageSize: 100 } : { keywords }),
    }),
  );
  return {
    source: "google_ads_api" as const,
    currency: account.results[0].customer.currencyCode,
    ...parsePlan(payload, input.mode),
  };
}

async function run(context: Context, request: AdsPlan) {
  const input = adsPlanSchema.parse(request);
  const config = await configuration(context);
  if (!config || input.projectId !== context.projectId)
    return { ok: false as const, reason: "disabled" as const };
  // A single customer per installation. The database lease covers concurrent
  // workers as well as repeated clicks. Never retry or page automatically.
  const key = "ads-planner:" + context.organizationId;
  const lease = await DataRefreshClaimRepository.claim(
    key,
    context.organizationId,
  );
  if (!lease) return { ok: false as const, reason: "busy" as const };
  let delay = 15_000;
  try {
    const plan = await readPlan(config, input);
    return { ok: true as const, ...plan };
  } catch (error) {
    // Neither provider bodies nor validation errors can leave the service.
    const reason = error instanceof PlannerError ? error.reason : "unavailable";
    if (reason === "quota") delay = 60_000;
    return { ok: false as const, reason };
  } finally {
    await DataRefreshClaimRepository.finish(key, lease, delay);
  }
}

export const PlannerService = {
  run,
  available: async (context: Context) => Boolean(await configuration(context)),
};
