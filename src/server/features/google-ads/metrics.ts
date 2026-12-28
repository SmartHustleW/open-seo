import { sortBy } from "remeda";
import { z } from "zod";

const count = z
  .union([z.string().regex(/^\d+$/), z.number()])
  .pipe(z.coerce.number<string | number>().int().nonnegative());
const months = [
  "JANUARY",
  "FEBRUARY",
  "MARCH",
  "APRIL",
  "MAY",
  "JUNE",
  "JULY",
  "AUGUST",
  "SEPTEMBER",
  "OCTOBER",
  "NOVEMBER",
  "DECEMBER",
] as const;
const metrics = z.object({
  avgMonthlySearches: count.nullish(),
  competition: z
    .enum(["UNSPECIFIED", "UNKNOWN", "LOW", "MEDIUM", "HIGH"])
    .nullish(),
  competitionIndex: count.pipe(z.number().max(100)).nullish(),
  lowTopOfPageBidMicros: count.nullish(),
  highTopOfPageBidMicros: count.nullish(),
  monthlySearchVolumes: z
    .array(
      z.object({
        year: count.pipe(z.number().min(2000).max(2100)),
        month: z.enum(months),
        monthlySearches: count.nullish(),
      }),
    )
    .max(60)
    .optional(),
});
const responseSchema = z.object({
  results: z
    .array(
      z.object({
        text: z.string().min(1),
        closeVariants: z.array(z.string()).optional(),
        keywordIdeaMetrics: metrics.nullish(),
        keywordMetrics: metrics.nullish(),
      }),
    )
    .max(100)
    .optional(),
  nextPageToken: z.string().optional(),
});

function normalize(data: z.infer<typeof metrics> | null | undefined) {
  const monthly = sortBy(
    (data?.monthlySearchVolumes ?? []).map((row) => ({
      month: row.year * 12 + months.indexOf(row.month),
      volume: row.monthlySearches ?? null,
    })),
    (row) => row.month,
  );
  const six = monthly.slice(-6);
  let changePercent: number | null = null;
  if (
    six.length === 6 &&
    six.every(
      (item, index) =>
        item.volume !== null && item.month === six[0].month + index,
    )
  ) {
    const volumes = six.map((item) => item.volume ?? 0);
    const before = volumes[0] + volumes[1] + volumes[2];
    const after = volumes[3] + volumes[4] + volumes[5];
    if (before > 0)
      changePercent = Math.round(((after - before) * 1000) / before) / 10;
  }
  return {
    averageMonthlySearches: data?.avgMonthlySearches ?? null,
    monthly: monthly.map(({ month, volume }) => ({
      date: `${Math.floor(month / 12)}-${String((month % 12) + 1).padStart(2, "0")}`,
      volume,
    })),
    changePercent,
    adCompetition: data?.competition ?? null,
    adCompetitionIndex: data?.competitionIndex ?? null,
    bidLow:
      data?.lowTopOfPageBidMicros == null
        ? null
        : data.lowTopOfPageBidMicros / 1_000_000,
    bidHigh:
      data?.highTopOfPageBidMicros == null
        ? null
        : data.highTopOfPageBidMicros / 1_000_000,
  };
}

export function parsePlan(payload: unknown, mode: "ideas" | "history") {
  const result = responseSchema.parse(payload);
  return {
    hasMore: Boolean(result.nextPageToken),
    rows: (result.results ?? []).map((row) => ({
      keyword: row.text,
      closeVariants: row.closeVariants ?? [],
      ...normalize(
        mode === "ideas" ? row.keywordIdeaMetrics : row.keywordMetrics,
      ),
    })),
  };
}
