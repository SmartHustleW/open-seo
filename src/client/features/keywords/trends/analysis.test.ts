import { expect, it } from "vitest";
import { readTrends } from "./readTrends";
import { timelineReport, topRegions } from "./analysis";

function analyze(text: string, today = "2026-01-10") {
  const input = readTrends(text);
  if (input.kind !== "timeline") throw new Error("Timeline required");
  return timelineReport(input, today);
}
const monthly =
  "Month,coffee\n2025-07,10\n2025-08,20\n2025-09,30\n2025-10,40\n2025-11,50\n2025-12,60";
const report = analyze(
  '\uFEFFCategory: All categories\r\n\r\n月份,"coffee, tea: (US)",coffee\r\n2025-07,10,50\r\n2025-08,20,50\r\n2025-09,30,50\r\n2025-10,40,50\r\n2025-11,50,50\r\n2025-12,60,50\r\n2026-01,100,100',
);
it("keeps series in one export on their original scale and excludes the partial tail", () => {
  expect(report.window).toEqual({
    startDate: "2025-07-01",
    splitDate: "2025-10-01",
    endExclusive: "2026-01-01",
  });
  expect(report.rows).toMatchObject([
    { before: 20, after: 50, change: 150 },
    { before: 50, after: 50, change: 0 },
  ]);
});
it.each(["<1", "", "—"])(
  "does not coerce censored or missing scores into measured zeros",
  (cell) => {
    expect(
      analyze(monthly.replace(",10", "," + cell)).rows[0].change,
    ).toBeNull();
  },
);
it("does not extrapolate from a zero baseline", () => {
  const row = analyze(monthly.replace(/,([123])0/g, ",0")).rows[0];
  expect(row).toMatchObject({ before: 0, after: 50, change: null });
});
it("excludes a window with an internal date gap even when six rows are present", () => {
  expect(analyze(monthly.replace("2025-07", "2025-06")).window).toBeNull();
});
it.each([
  ["Day", 56, 1],
  ["Week", 8, 7],
] as const)(
  "aligns two complete 28-day windows for %s exports",
  (header, count, step) => {
    const dates = Array.from(
      { length: count },
      (_, i) =>
        new Date(Date.UTC(2025, 0, 1 + i * step)).toISOString().slice(0, 10) +
        ",55",
    );
    expect(analyze(header + ",tea\n" + dates.join("\n")).window).toEqual({
      startDate: "2025-01-01",
      splitDate: "2025-01-29",
      endExclusive: "2025-02-26",
    });
  },
);
it("only suggests a publication month for repeated distinct annual peaks", () => {
  const samples = Array.from(
    { length: 24 },
    (_, i) =>
      new Date(Date.UTC(2024, i, 1)).toISOString().slice(0, 7) +
      "," +
      (i % 12 === 0 ? 95 : 25),
  );
  const csv = "Month,yearly\n" + samples.join("\n");
  expect(analyze(csv).rows[0].seasonal).toEqual({
    month: 1,
    prepare: 12,
    hits: 2,
    years: 2,
  });
  expect(
    analyze(csv.replace("2025-01,95", "2025-01,25")).rows[0].seasonal,
  ).toBeNull();
});
it("ranks comparable region shares and retains known zeros", () => {
  const data = readTrends(
    "地区,tea,coffee\nEast,51%,49%\nWest,90%,10%\nNorth,<1,100%\nSouth,0%,100%",
  );
  if (data.kind !== "regions") throw new Error("Regions required");
  expect(data.unit).toBe("share");
  expect(topRegions(data, 0)).toEqual([
    { name: "West", score: 90 },
    { name: "East", score: 51 },
    { name: "South", score: 0 },
  ]);
});
it("ignores top queries and preserves reported breakout labels without inventing percentages", () => {
  expect(
    readTrends(
      'tea\nTOP\ncoffee,100\n\nRISING\ngreen tea,Breakout\n"tea, chai","+5,000%"\ntea bags,+80%',
    ),
  ).toMatchObject({
    queries: [
      { term: "green tea", breakout: true, percent: null },
      { term: "tea, chai", breakout: true, percent: 5000 },
      { term: "tea bags", breakout: false, percent: 80 },
    ],
  });
});
it.each([
  "Day,x\n2025-02-30,1",
  "Week,x\n2025-01-01,101",
  "Month,x\n2025-01,1\n2025-01,2",
  "Region,x,y\nTexas,100",
  "Month,x,x\n2025-02,10,10",
  "foo,bar",
])("rejects invalid or ambiguous exports", (csv) =>
  expect(() => readTrends(csv)).toThrow(),
);
it("recognizes a rising section after a query named like an axis", () => {
  expect(
    readTrends("TOP\nday,100\nRISING\nSearch term,Increase\nsummer camp,+240%"),
  ).toMatchObject({
    kind: "rising",
    queries: [{ term: "summer camp", percent: 240 }],
  });
});
const weeklyReport = (rows: string[]) =>
  analyze("Week,camp\n" + rows.join("\n")).rows[0];
it("requires every weekly start of the year before counting its peak", () => {
  const weeks = Array.from({ length: 105 }, (_, i) => {
    const day = new Date(Date.UTC(2024, 0, 1 + i * 7));
    return (
      day.toISOString().slice(0, 10) + "," + (day.getUTCMonth() === 5 ? 95 : 25)
    );
  });
  expect(weeklyReport(weeks).seasonal?.month).toBe(6);
  expect(weeklyReport(weeks.slice(1)).seasonal).toBeNull();
});
