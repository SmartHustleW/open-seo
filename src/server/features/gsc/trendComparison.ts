import { z } from "zod";
import { GscService } from "./services/GscService";
import { resolveDateRange } from "./searchAnalytics";
import { withGscConnection } from "./services/searchPerformance";

const dayMs = 86400000;
export const trendComparisonSchema = z
  .object({
    projectId: z.string().min(1),
    query: z.string().trim().min(1).max(256),
    country: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z]{3}$/)
      .optional(),
    startDate: z.iso.date(),
    splitDate: z.iso.date(),
    endExclusive: z.iso.date(),
  })
  .strict()
  .refine(
    ({ startDate, splitDate, endExclusive }) =>
      startDate < splitDate &&
      splitDate < endExclusive &&
      Date.parse(endExclusive) - Date.parse(startDate) <= 186 * dayMs,
  );

export async function compareSearchConsole(
  data: z.infer<typeof trendComparisonSchema>,
) {
  const { startDate, splitDate, endExclusive } = data;
  const endDate = new Date(Date.parse(endExclusive) - dayMs)
    .toISOString()
    .slice(0, 10);
  const limits = resolveDateRange({ dateRange: "last_16_months" });
  if (startDate < limits.startDate || endDate > limits.endDate)
    return { status: "outside" as const };
  const result = await withGscConnection(async () => {
    const { rows } = await GscService.getPerformance({
      projectId: data.projectId,
      startDate,
      endDate,
      type: "web",
      dataState: "final",
      dimensions: ["date"],
      rowLimit: 186,
      filters: [
        { dimension: "query", operator: "equals", expression: data.query },
        ...(data.country
          ? [
              {
                dimension: "country" as const,
                operator: "equals" as const,
                expression: data.country,
              },
            ]
          : []),
      ],
    });
    function summarize(start: string, end: string) {
      const matches = rows.filter(
        (row) => row.keys?.[0] && row.keys[0] >= start && row.keys[0] < end,
      );
      return {
        days: (Date.parse(end) - Date.parse(start)) / dayMs,
        reported: matches.length,
        impressions: matches.length
          ? matches.reduce((n, row) => n + row.impressions, 0)
          : null,
        clicks: matches.length
          ? matches.reduce((n, row) => n + row.clicks, 0)
          : null,
      };
    }
    return {
      before: summarize(startDate, splitDate),
      after: summarize(splitDate, endExclusive),
    };
  });
  if (!result.connected) return { status: "disconnected" as const };
  return {
    status: "ready" as const,
    before: result.before,
    after: result.after,
  };
}
