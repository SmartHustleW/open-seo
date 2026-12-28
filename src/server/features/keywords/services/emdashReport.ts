import type {
  EnsuredProject,
  EnsuredUserContext,
} from "@/middleware/ensure-user/types";
import { belongsToProperty, publicationDay } from "@/shared/publication";
import { GscService } from "@/server/features/gsc/services/GscService";
import { resolveDateRange } from "@/server/features/gsc/searchAnalytics";
import { withGscConnection } from "@/server/features/gsc/services/searchPerformance";
import { listOpportunityMetrics } from "../repositories/opportunityMetrics";
import { readEmdash } from "./emdashRead";
import { analyzeEmdash } from "./emdashAnalysis";

const shift = (date: string) =>
  new Date(Date.parse(date) - 28 * 86400000).toISOString().slice(0, 10);

async function searchSignals(projectId: string, urls: string[], today: string) {
  const range = resolveDateRange(
    { dateRange: "last_28_days" },
    new Date(today),
  );
  const previousRange = {
    startDate: shift(range.startDate),
    endDate: shift(range.endDate),
  };
  const empty = {
    range,
    previousRange,
    current: [],
    previous: [],
    pairs: [],
    truncated: false,
  };
  if (!urls.length) return { ...empty, status: "unmapped" as const };
  try {
    const connection = await GscService.getConnection(projectId);
    if (!connection) return { ...empty, status: "disconnected" as const };
    if (!urls.some((url) => belongsToProperty(url, connection.siteUrl)))
      return { ...empty, status: "outside" as const };
    const limit = 5000;
    const result = await withGscConnection(async () => {
      const query = (dates: typeof range, pairs = false) =>
        GscService.getPerformance({
          projectId,
          ...dates,
          type: "web",
          scope: "overall",
          dimensions: pairs ? ["query", "page"] : ["page"],
          dataState: "final",
          rowLimit: limit,
        });
      const reports = await Promise.all([
        query(range),
        query(previousRange),
        query(range, true),
      ]);
      if (reports.some((r) => r.siteUrl !== connection.siteUrl))
        throw new Error("Property changed");
      return {
        current: reports[0].rows,
        previous: reports[1].rows,
        pairs: reports[2].rows,
        truncated: reports.some((r) => r.rows.length >= limit),
      };
    });
    if (!result.connected) return { ...empty, status: "disconnected" as const };
    return { range, previousRange, ...result, status: "ready" as const };
  } catch {
    return { ...empty, status: "unavailable" as const };
  }
}

export async function emdashReport(
  ctx: Pick<EnsuredUserContext, "role" | "organizationId"> & {
    projectId: string;
    project: Pick<EnsuredProject, "locationCode" | "languageCode">;
  },
) {
  const snapshot = await readEmdash(ctx);
  if (snapshot.status !== "ready") return snapshot;
  const { projectId, project } = ctx;
  const today = publicationDay();
  const { articles, site, collection, truncated, skipped } = snapshot;
  const urls = articles.flatMap((a) => (a.url ? [a.url] : []));
  const [signals, saved] = await Promise.all([
    searchSignals(projectId, urls, today),
    listOpportunityMetrics({
      projectId,
      locationCode: project.locationCode,
      languageCode: project.languageCode,
    }).catch(() => null),
  ]);
  const { range, previousRange, status } = signals;
  return {
    status: "ready" as const,
    today,
    site,
    collection,
    skipped,
    truncated,
    unmapped: articles.length - urls.length,
    gsc: { range, previousRange, status, truncated: signals.truncated },
    saved: saved?.length ?? null,
    ...analyzeEmdash(
      articles,
      (saved ?? []).map(({ keyword, volume }) => ({ keyword, volume })),
      signals,
      today,
    ),
  };
}
