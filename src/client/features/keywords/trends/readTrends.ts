import Papa from "papaparse";

const periods = new Map<string, "day" | "week" | "month">([
  ["day", "day"],
  ["日", "day"],
  ["日期", "day"],
  ["天", "day"],
  ["week", "week"],
  ["周", "week"],
  ["週", "week"],
  ["month", "month"],
  ["月", "month"],
  ["月份", "month"],
]);
const region =
  /^(country|region|subregion|sub-region|city|metro|国家|國家|地区|地區|子区域|次區域|城市)$/i;
const rising =
  /^(rising|rising searches|rising queries|上升|飙升|竄升|搜索量上升|搜尋量竄升)$/i;
const breakout = /^(breakout|暴增|飙升|激增|大幅增加|突破性增长|急遽上升)$/i;
export const csvBytes = 1024 * 1024;

// A censored observation must stay distinguishable from a zero.
export type Value = number | "<1" | null;
export type Period = "day" | "week" | "month";
export type Series = { label: string; values: Value[] };
export type Timeline = {
  kind: "timeline";
  period: Period;
  dates: string[];
  series: Series[];
};

function indexValue(cell: string): Value {
  const value = cell.replace(/%$/, "").trim();
  if (!value || value === "—" || value === "-") return null;
  if (value === "<1") return "<1";
  if (!/^\d{1,3}$/.test(value) || Number(value) > 100)
    throw new Error("Expected an interest index from 0 to 100.");
  return Number(value);
}

function dateKey(value: string, period: Period) {
  const iso =
    period === "month" && /^\d{4}-\d\d$/.test(value) ? value + "-01" : value;
  const day = new Date(iso + "T00:00:00Z");
  if (
    !Number.isFinite(day.getTime()) ||
    day.toISOString().slice(0, 10) !== iso ||
    (period === "month" && day.getUTCDate() !== 1)
  )
    throw new Error("Use ISO dates such as 2025-04 or 2025-04-01.");
  return iso;
}

function risingHeader(row: string[]) {
  return (
    row.length === 2 &&
    /^(query|search term|search query|related queries|搜索字词|搜尋字詞)$/i.test(
      row[0],
    ) &&
    /growth|increase|rising|change|上升|增长/i.test(row[1])
  );
}

function readRising(rows: string[][]) {
  const result = [];
  const offset = rows.length && risingHeader(rows[0]) ? 1 : 0;
  for (const [term, raw, ...extra] of rows.slice(offset)) {
    if (!raw && /^(top|热门|熱門)$/i.test(term)) break;
    if (extra.length || !term || !raw)
      throw new Error("Check the query and percentage columns.");
    const isBreakout = breakout.test(raw);
    if (!isBreakout && !/^\+?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?%$/.test(raw))
      throw new Error("Rising queries need percentages or Breakout labels.");
    const percent = isBreakout ? null : Number(raw.replace(/[,％%]/g, ""));
    if (percent !== null && !Number.isFinite(percent))
      throw new Error("Invalid growth percentage.");
    result.push({
      term,
      percent,
      breakout: isBreakout || (percent !== null && percent >= 5000),
    });
  }
  if (!result.length) throw new Error("No rising queries found.");
  return { kind: "rising" as const, queries: result };
}

export function readTrends(text: string) {
  if (text.length > csvBytes) throw new Error("Use a CSV under 1 MB.");
  const parsed = Papa.parse<string[]>(text, {
    delimiter: ",",
    skipEmptyLines: "greedy",
    preview: 5010,
  });
  if (
    parsed.errors.length ||
    parsed.meta.truncated ||
    parsed.data.length > 5000
  )
    throw new Error("Check the CSV format and keep the file under 5,000 rows.");
  const rows = parsed.data.map((row) => row.map((cell) => cell.trim()));
  if (
    rows.some((row) => row.length > 7 || row.some((cell) => cell.length > 512))
  )
    throw new Error("Use a Google Trends export with up to five series.");
  // A TOP query can itself be "day" or "region". Look for a RISING section first.
  const marker = rows.findIndex(
    (row) => row.length === 1 && rising.test(row[0]),
  );
  if (marker >= 0) return readRising(rows.slice(marker + 1));
  const start = rows.findIndex(
    (row) =>
      periods.has(row[0].toLowerCase()) ||
      region.test(row[0]) ||
      risingHeader(row),
  );
  if (start < 0)
    throw new Error(
      "Choose a Trends CSV for interest over time, interest by region or rising queries.",
    );
  const [axis, ...labels] = rows[start];
  const body = rows.slice(start + 1);
  if (!periods.has(axis.toLowerCase()) && !region.test(axis))
    return readRising(body);
  if (
    !body.length ||
    !labels.length ||
    labels.length > 5 ||
    labels.some((label) => !label) ||
    new Set(labels).size !== labels.length ||
    body.some((row) => !row[0] || row.length !== labels.length + 1)
  )
    throw new Error("Check the headers and column counts in the export.");
  const series = labels.map((label, i) => ({
    label,
    values: body.map((row) => indexValue(row[i + 1])),
  }));
  const keys = body.map((row) => row[0]);
  const period = periods.get(axis.toLowerCase());
  if (!period) {
    const percentages = body.some((row) =>
      row.slice(1).some((cell) => cell.endsWith("%")),
    );
    if (
      percentages &&
      body.some((row) => row.slice(1).some((cell) => /^\d+$/.test(cell)))
    )
      throw new Error("Region scores must use a consistent unit.");
    return {
      kind: "regions" as const,
      regions: keys,
      series,
      unit: percentages ? ("share" as const) : ("index" as const),
    };
  }
  const dates = keys.map((value) => dateKey(value, period));
  if (dates.some((date, i) => i > 0 && dates[i - 1] >= date))
    throw new Error("Dates must be unique and in ascending order.");
  return { kind: "timeline" as const, period, dates, series };
}

export type TrendsFile = ReturnType<typeof readTrends>;
