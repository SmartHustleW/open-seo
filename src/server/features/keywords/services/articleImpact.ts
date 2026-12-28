import { GscService } from "@/server/features/gsc/services/GscService";
import {
  GSC_DATA_LAG_DAYS,
  resolveDateRange,
} from "@/server/features/gsc/searchAnalytics";
import { sumSearchTotals } from "@/server/features/gsc/searchPerformanceReport";
import { withGscConnection } from "@/server/features/gsc/services/searchPerformance";
import { belongsToProperty, publicationDay } from "@/shared/publication";
import type { GscSearchAnalyticsRow } from "@/server/lib/gscClient";

function summary(rows: GscSearchAnalyticsRow[], start: string, end: string) {
  const available = rows.filter((row) => {
    const day = row.keys?.[0];
    return day && day >= start && day <= end;
  });
  return {
    start,
    end,
    reported: available.length,
    totals: available.length ? sumSearchTotals(available) : null,
  };
}
type Window = ReturnType<typeof summary>;
function advice(before: Window, after: Window, days: number) {
  const a = before.totals,
    b = after.totals;
  if (!b)
    return "No rows after publication. Check the canonical URL and indexing.";
  if (after.reported < Math.ceil(days * 0.7))
    return "Sparse reporting. Check the URL and wait for more data.";
  if (
    a &&
    before.reported >= Math.ceil(days * 0.7) &&
    a.clicks >= 20 &&
    b.clicks <= a.clicks * 0.8
  )
    return "Clicks fell at least 20%. Review demand, competing URLs and outdated sections.";
  if (b.impressions >= 100 && b.ctr < 0.01)
    return "Low CTR. Compare the title and description with search intent.";
  if (!a)
    return "No baseline reported. Use the next checkpoint to assess progress.";
  return "Monitor traffic and check query changes before editing.";
}
export async function articleImpact(
  projectId: string,
  page: string,
  date: string,
) {
  const today = publicationDay();
  const shifted = (days: number) =>
    new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);
  const windows = [7, 28, 90].map((days) => {
    const start = shifted(-days),
      end = shifted(days),
      readyOn = shifted(days + GSC_DATA_LAG_DAYS);
    const expired =
      resolveDateRange({ startDate: start, endDate: end }, new Date(today))
        .startDate !== start;
    return {
      days,
      start,
      end,
      readyOn,
      expired,
      due: !expired && readyOn <= today,
    };
  });
  const range = windows.filter((w) => w.due).at(-1);
  try {
    const connection = await GscService.getConnection(projectId);
    if (!connection) return { status: "disconnected" as const };
    if (!belongsToProperty(page, connection.siteUrl))
      return { status: "outside" as const };
    let rows: GscSearchAnalyticsRow[] = [];
    if (range) {
      const result = await withGscConnection(() =>
        GscService.getPerformance({
          projectId,
          type: "web",
          scope: "overall",
          dimensions: ["date"],
          dataState: "final",
          startDate: range.start,
          endDate: range.end,
          rowLimit: range.days * 2 + 1,
          filters: [
            { dimension: "page", operator: "equals", expression: page },
          ],
        }),
      );
      if (!result.connected) return { status: "disconnected" as const };
      if (
        result.siteUrl !== connection.siteUrl ||
        result.request.startDate !== range.start
      )
        return { status: "changed" as const };
      rows = result.rows;
    }
    return {
      status: "ok" as const,
      periods: windows.map((w) => {
        if (!w.due) return { ...w, report: null };
        const before = summary(rows, w.start, shifted(-1));
        const after = summary(rows, shifted(1), w.end);
        return {
          ...w,
          report: { before, after, advice: advice(before, after, w.days) },
        };
      }),
    };
  } catch {
    return { status: "unavailable" as const };
  }
}
