import { sortBy } from "remeda";
import type { EnsuredProject } from "@/middleware/ensure-user/types";
import { ALPHA2 } from "@/shared/search-countries";
import {
  getIsoCountryCode,
  LOCATION_OPTIONS,
} from "@/shared/keyword-locations";
import { resolveDateRange } from "@/server/features/gsc/searchAnalytics";
import { bestPagePerQuery } from "@/server/features/gsc/searchPerformanceReport";
import { withGscConnection } from "@/server/features/gsc/services/searchPerformance";
import { GscService } from "@/server/features/gsc/services/GscService";
import { listOpportunityMetrics } from "../repositories/opportunityMetrics";

async function readGsc(projectId: string, country: string | undefined) {
  const range = resolveDateRange({ dateRange: "last_28_days" });
  const empty = { ...range, rows: [], truncated: false };
  if (!country) return { ...empty, status: "unsupported" as const };
  try {
    const result = await withGscConnection(async () => {
      const { rows } = await GscService.getPerformance({
        projectId,
        ...range,
        type: "web",
        dataState: "final",
        dimensions: ["query", "page"],
        rowLimit: 2500,
        filters: [
          { dimension: "country", operator: "equals", expression: country },
        ],
      });
      const best = sortBy(
        bestPagePerQuery(rows),
        [(r) => r.impressions, "desc"],
        (r) => r.query,
      );
      return {
        rows: best.slice(0, 250),
        truncated: rows.length >= 2500 || best.length > 250,
      };
    });
    if (!result.connected) return { ...empty, status: "disconnected" as const };
    return {
      ...range,
      rows: result.rows,
      truncated: result.truncated,
      status: "ready" as const,
    };
  } catch {
    // Keep the local shortlist available on API outages. Never forward provider errors.
    return { ...empty, status: "unavailable" as const };
  }
}

export async function opportunitySnapshot(
  project: Pick<
    EnsuredProject,
    "id" | "locationCode" | "languageCode" | "domain"
  >,
) {
  const { id: projectId, locationCode, languageCode } = project;
  const location = LOCATION_OPTIONS.find((item) => item.code === locationCode);
  const iso = location ? getIsoCountryCode(locationCode) : undefined;
  const country = [...ALPHA2].find(([, code]) => code === iso)?.[0];
  const [saved, gsc] = await Promise.all([
    listOpportunityMetrics({
      projectId,
      locationCode,
      languageCode,
    }),
    readGsc(projectId, country),
  ]);
  return {
    market: {
      locationCode,
      languageCode,
      country: location?.label ?? "Unknown market",
    },
    domain: project.domain,
    saved,
    gsc,
    asOf: new Date().toISOString().slice(0, 10),
  };
}
