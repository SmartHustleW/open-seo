import { env } from "cloudflare:workers";
import { z } from "zod";
import { jsonCodec } from "@/shared/json";
import { publicationDay } from "@/shared/publication";
import { AppError } from "@/server/lib/errors";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";
import { AuthRepository } from "@/server/auth/repositories/AuthRepository";
import { ProjectService } from "@/server/features/projects/services/ProjectService";
import { DataRefreshClaimRepository as leases } from "@/server/features/dashboard/repositories/DataRefreshClaimRepository";
import { GscService } from "@/server/features/gsc/services/GscService";
import { emdashReader } from "./cmsDraft";
import { emdashReport } from "./emdashReport";
import {
  dailyDigest,
  dailySchema,
  fullWeeks,
  weeklyDigest,
  weekSchema,
} from "./emdashDigest";

type Context = Parameters<typeof emdashReport>[0] & { userId: string };
const config = z.object({
  id: z.string(),
  userId: z.string(),
  organizationId: z.string(),
  binding: z.string(),
});
type Schedule = z.infer<typeof config>;
const state = z.object({
  daily: dailySchema.nullable(),
  weekly: weekSchema.nullable(),
  failedAt: z.string().nullable(),
  weekFailed: z.boolean(),
});
type State = z.infer<typeof state>;
const empty: State = {
  daily: null,
  weekly: null,
  failedAt: null,
  weekFailed: false,
};
const key = (projectId: string) => "emdash-agent:v1:" + projectId;
const resultKey = (id: string) => "emdash-digest:v1:" + id;
async function schedule(projectId: string) {
  const raw = await env.KV.get(key(projectId));
  return raw ? jsonCodec(config).parse(raw) : null;
}
async function read(id: string) {
  const raw = await env.KV.get(resultKey(id));
  return raw ? jsonCodec(state).parse(raw) : empty;
}

async function binding(ctx: Context) {
  const cms = await emdashReader(ctx);
  if (!cms) return null;
  const gsc = await GscService.getConnection(ctx.projectId);
  const property = gsc?.siteUrl ?? null;
  return {
    property,
    signature: JSON.stringify([
      ctx.organizationId,
      ctx.projectId,
      cms.target,
      await getOptionalEnvValue("EMDASH_PUBLIC_PATTERN"),
      ctx.project.locationCode,
      ctx.project.languageCode,
      property,
      gsc?.connectedByUserId,
      gsc?.gscAccountId,
    ]),
  };
}

export async function agentStatus(ctx: Context) {
  const active = await binding(ctx);
  if (!active) throw new AppError("FORBIDDEN");
  const saved = await schedule(ctx.projectId);
  const changed =
    !!saved &&
    (saved.organizationId !== ctx.organizationId ||
      saved.binding !== active.signature);
  const { locationCode, languageCode } = ctx.project;
  return {
    enabled: !!saved,
    changed,
    property: active.property,
    market: { locationCode, languageCode },
    draftOwner: ctx.userId,
    ...(!saved || changed ? empty : await read(saved.id)),
  };
}

export async function setAgent(ctx: Context, enabled: boolean) {
  const active = await binding(ctx);
  if (!active) throw new AppError("FORBIDDEN");
  const { projectId, userId, organizationId } = ctx;
  const saved = await schedule(projectId);
  if (enabled) {
    if (saved) throw new AppError("VALIDATION_ERROR");
    await env.KV.put(
      key(projectId),
      JSON.stringify({
        userId,
        organizationId,
        binding: active.signature,
        id: crypto.randomUUID(),
      }),
    );
  } else if (saved) {
    await env.KV.delete(key(projectId));
    await env.KV.delete(resultKey(saved.id));
  }
}

async function resolveActor(projectId: string, saved: Schedule) {
  const { organizationId, userId } = saved;
  const member = await AuthRepository.getMembership(userId, organizationId);
  if (!member) return null;
  const actor = { organizationId, userId, role: member.role };
  const project = await ProjectService.getAccessibleProject(actor, projectId);
  if (!project) return null;
  const ctx = { ...actor, projectId, project };
  const active = await binding(ctx);
  return active && active.signature === saved.binding
    ? { ctx, property: active.property }
    : null;
}

async function refresh(ctx: Context, property: string | null, old: State) {
  const report = await emdashReport(ctx);
  if (
    report.status !== "ready" ||
    report.gsc.status === "unavailable" ||
    (property && report.gsc.status === "disconnected")
  )
    throw new Error("Read failed");
  const daily = dailyDigest(report, ctx.project.languageCode);
  let weekly =
      old.weekly &&
      Date.parse(report.today) - Date.parse(old.weekly.range.endDate) <
        14 * 86400000
        ? old.weekly
        : null,
    weekFailed = false;
  const { range, previousRange } = fullWeeks(report.gsc.range.endDate);
  if (
    property &&
    report.gsc.status === "ready" &&
    weekly?.range.endDate !== range.endDate
  ) {
    const limit = 5000;
    const fetchWeek = (dates: typeof range) =>
      GscService.getPerformance({
        projectId: ctx.projectId,
        ...dates,
        type: "web",
        scope: "overall",
        dimensions: ["page"],
        dataState: "final",
        rowLimit: limit,
      });
    try {
      const [current, prior] = await Promise.all([
        fetchWeek(range),
        fetchWeek(previousRange),
      ]);
      if (current.siteUrl !== property || prior.siteUrl !== property)
        throw new Error("Property changed");
      weekly = weeklyDigest(report, current.rows, prior.rows, limit);
    } catch {
      weekFailed = true;
    }
  }
  return { daily, weekly, weekFailed, failedAt: null };
}

async function storeFailure(id: string, old: State) {
  // Repeated failed reads must not indefinitely retain old page and query data.
  const cutoff = Date.now() - 14 * 86400000;
  const remaining = old.daily ? Date.parse(old.daily.date) - cutoff : 0;
  const keep = remaining > 0;
  await env.KV.put(
    resultKey(id),
    JSON.stringify({
      ...(keep ? old : empty),
      failedAt: new Date().toISOString(),
    }),
    {
      expirationTtl: keep
        ? Math.max(3600, Math.floor(remaining / 1000))
        : 86400,
    },
  );
}

export async function runEmdashAgent() {
  if ((await getOptionalEnvValue("AUTH_MODE")) !== "password") return;
  const projectId = await getOptionalEnvValue("OPENSEO_CMS_PROJECT_ID");
  if (!projectId) return;
  const saved = await schedule(projectId);
  if (!saved) return;
  const old = await read(saved.id);
  const day = publicationDay();
  if (
    old.daily?.date === day ||
    (old.failedAt && Date.now() - Date.parse(old.failedAt) < 3600000)
  )
    return;
  // Avoid creating a foreign-keyed lease for a deleted organization.
  const actor = await resolveActor(projectId, saved);
  if (!actor) {
    if ((await schedule(projectId))?.id === saved.id)
      await storeFailure(saved.id, old);
    return;
  }
  const claim = "emdash-scan:" + projectId;
  const token = await leases.claim(claim, saved.organizationId);
  if (!token) return;
  try {
    if (
      (await schedule(projectId))?.id !== saved.id ||
      (await read(saved.id)).daily?.date === day
    )
      return;
    let next: State;
    try {
      next = await refresh(actor.ctx, actor.property, old);
      if (!(await resolveActor(projectId, saved)))
        throw new Error("Access changed");
    } catch {
      if ((await schedule(projectId))?.id === saved.id)
        await storeFailure(saved.id, old);
      return;
    }
    // A stopped or replaced schedule can't publish a late result to its successor.
    if ((await schedule(projectId))?.id !== saved.id) return;
    await env.KV.put(resultKey(saved.id), JSON.stringify(next), {
      expirationTtl: 14 * 86400,
    });
  } finally {
    await leases.finish(claim, token, 60000);
  }
}
