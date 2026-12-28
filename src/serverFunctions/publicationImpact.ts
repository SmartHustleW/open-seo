import { createServerFn } from "@tanstack/react-start";
import { publicationDay, publicationImpactSchema } from "@/shared/publication";
import { AppError } from "@/server/lib/errors";
import { GscService } from "@/server/features/gsc/services/GscService";
import {
  GSC_DATA_LAG_DAYS,
  resolveDateRange,
} from "@/server/features/gsc/searchAnalytics";
import { sumSearchTotals } from "@/server/features/gsc/searchPerformanceReport";
import { withGscConnection } from "@/server/features/gsc/services/searchPerformance";
import { requireProjectContext } from "@/serverFunctions/middleware";

// Compare the same exact page for two full windows. Never substitute the
// opportunities snapshot or a report with the user's current filters.
export const getPublicationImpact = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(publicationImpactSchema)
  .handler(async ({ data, context }) => {
    const shifted = (days: number) =>
      new Date(Date.parse(data.date) + days * 86400000)
        .toISOString()
        .slice(0, 10);
    const startDate = shifted(-28);
    const endDate = shifted(28);
    const readyOn = shifted(28 + GSC_DATA_LAG_DAYS);
    if (publicationDay() < readyOn)
      return { status: "waiting" as const, readyOn };
    if (resolveDateRange({ startDate, endDate }).startDate !== startDate)
      return { status: "expired" as const };
    return withGscConnection(async () => {
      const result = await GscService.getPerformance({
        projectId: context.projectId,
        type: "web",
        scope: "overall",
        dimensions: ["date"],
        rowLimit: 57,
        startDate,
        endDate,
        dataState: "final",
        filters: [
          { dimension: "page", operator: "equals", expression: data.page },
        ],
      });
      if (result.siteUrl !== data.property)
        throw new AppError(
          "VALIDATION_ERROR",
          "Search Console property changed. Reload this report.",
        );
      function period(from: string, to: string) {
        const rows = result.rows.filter((row) => {
          const day = row.keys?.[0];
          return day && day >= from && day <= to;
        });
        return {
          startDate: from,
          endDate: to,
          reportedDays: rows.length,
          totals: rows.length ? sumSearchTotals(rows) : null,
        };
      }
      return {
        before: period(startDate, shifted(-1)),
        after: period(shifted(1), endDate),
      };
    });
  });
