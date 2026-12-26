import { sortBy } from "remeda";
import type { Period, Timeline, TrendsFile, Value } from "./readTrends";

function nextDay(date: string, period: Period) {
  const d = new Date(date);
  if (period === "month") d.setUTCMonth(d.getUTCMonth() + 1);
  else d.setUTCDate(d.getUTCDate() + (period === "day" ? 1 : 7));
  return d.toISOString().slice(0, 10);
}

function average(values: Value[]) {
  const known = values.filter((v): v is number => typeof v === "number");
  if (!known.length || known.length !== values.length) return null;
  return known.reduce((sum, v) => sum + v, 0) / known.length;
}

// Use whole years with numeric observations in all 12 months. Require a
// repeatable peak, so a single viral event can't set the publishing calendar.
function season(data: Timeline, values: Value[], length: number) {
  const groups = new Map<string, Value[]>();
  for (let i = 0; i < length; i++) {
    const month = data.dates[i].slice(0, 7);
    const group = groups.get(month) ?? [];
    group.push(values[i]);
    groups.set(month, group);
  }
  const years = new Map<string, number[]>();
  for (const [month, group] of groups) {
    const first = new Date(month + "-01T00:00:00Z");
    const days = new Date(
      Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0),
    ).getUTCDate();
    // Weekly exports assign each observation to the month of its start.
    // Four rows can still omit the first or last week of a five-week month.
    const offset =
      (new Date(data.dates[0]).getUTCDay() - first.getUTCDay() + 7) % 7;
    const count = { day: days, week: Math.ceil((days - offset) / 7), month: 1 }[
      data.period
    ];
    const score = average(group);
    if (score === null || group.length < count) continue;
    const year = month.slice(0, 4);
    const scores = years.get(year) ?? [];
    scores.push(score);
    years.set(year, scores);
  }
  const complete = [...years.values()].filter((row) => row.length === 12);
  if (complete.length < 2) return null;
  const peaks = new Map<number, number>();
  for (const scores of complete) {
    const peak = Math.max(...scores);
    if (
      peak <= 0 ||
      peak < (1.25 * scores.reduce((a, b) => a + b, 0)) / 12 ||
      scores.filter((v) => v === peak).length !== 1
    )
      continue;
    const month = scores.indexOf(peak) + 1;
    peaks.set(month, (peaks.get(month) ?? 0) + 1);
  }
  for (const [month, hits] of peaks) {
    if (hits >= 2 && hits > complete.length / 2)
      return {
        month,
        hits,
        years: complete.length,
        prepare: month === 1 ? 12 : month - 1,
      };
  }
  return null;
}

export function timelineReport(data: Timeline, today: string) {
  // Hold back three days to avoid comparing a partial Trends period with GSC.
  const cutoff = new Date(today);
  cutoff.setUTCDate(cutoff.getUTCDate() - 2);
  const length = data.dates.filter(
    (date) => nextDay(date, data.period) <= cutoff.toISOString().slice(0, 10),
  ).length;
  const size = { day: 28, week: 4, month: 3 }[data.period];
  const start = length - 2 * size;
  const gaps = data.dates.map(
    (date, i) => i > 0 && date !== nextDay(data.dates[i - 1], data.period),
  );
  const window =
    start < 0 || gaps.slice(start + 1, length).some(Boolean)
      ? null
      : {
          startDate: data.dates[start],
          splitDate: data.dates[start + size],
          endExclusive: nextDay(data.dates[length - 1], data.period),
        };
  const rows = data.series.map(({ label, values }) => {
    const before = window ? average(values.slice(start, start + size)) : null;
    const after = window ? average(values.slice(start + size, length)) : null;
    return {
      label,
      before,
      after,
      change:
        after === null || before === null || before === 0
          ? null
          : Math.round(((after - before) / before) * 1000) / 10,
      seasonal: gaps.slice(0, length).some(Boolean)
        ? null
        : season(data, values, length),
    };
  });
  return { rows, window, length, gaps };
}

export function topRegions(
  data: Extract<TrendsFile, { kind: "regions" }>,
  index: number,
) {
  return sortBy(
    data.regions.flatMap((name, i) => {
      const score = data.series[index].values[i];
      return typeof score === "number" ? [{ name, score }] : [];
    }),
    [(row) => row.score, "desc"],
  );
}
