import type { Opportunity } from "./scoring";

const advice = {
  refresh:
    "Review the ranking page against the query and update the section that answers it.",
  plan: "Prepare content ahead of the recurring peak. Check existing pages before creating a new one.",
  create:
    "Check the site for a page with the same intent. Consider a new page only if no suitable page exists.",
  monitor:
    "Track the existing page before making changes. Prioritize updates at positions 4–20 with at least 30 impressions.",
  verify:
    "Confirm positive monthly demand or GSC impressions before assigning a priority.",
};
const month = (n: number) =>
  new Date(Date.UTC(2020, n - 1)).toLocaleString("en", {
    month: "long",
    timeZone: "UTC",
  });
export function EvidencePanel({ row }: { row: Opportunity }) {
  const { gsc, saved, ads, trends, volumeSource, difficulty, factors } = row;
  const peak = row.trendFresh ? trends?.seasonal : null;
  return (
    <>
      <strong>{advice[row.action]}</strong>
      <p>
        Coverage · {row.coverage}/4 factors · Demand {factors.demand ?? "—"}/30
        · Ranking {factors.ranking ?? "—"}/30 · Ease {factors.ease ?? "—"}/20 ·
        Timing {factors.timing ?? "—"}/20
      </p>
      <p>
        Volume source · {volumeSource ?? "—"} · Organic difficulty{" "}
        {difficulty ?? "—"} · Intent{" "}
        {row.cacheFresh ? (saved?.intent ?? "—") : "—"}
      </p>
      {saved && (
        <p>
          Saved metrics · {saved.fetchedAt?.slice(0, 10) ?? "No date"}
          {!row.cacheFresh && " · Excluded until refreshed"}
        </p>
      )}
      {ads && (
        <p>
          Ads · Last month {ads.lastMonth ?? "unknown, verify the export date"}
          {row.adsStale && " · Old data excluded"}
        </p>
      )}
      {gsc ? (
        <p>
          GSC · {gsc.impressions.toLocaleString("en")} impressions ·{" "}
          {gsc.clicks.toLocaleString("en")} clicks
          <br />
          {gsc.page}
        </p>
      ) : (
        <p>No matching page in this GSC sample.</p>
      )}
      {trends && (
        <p>
          Trends ·{" "}
          {row.change === null
            ? "No recent comparable periods"
            : row.change + "%"}{" "}
          {trends.window &&
            " · Periods starting " +
              trends.window.startDate +
              " and " +
              trends.window.splitDate}
          {peak &&
            " · Prepare in " +
              month(peak.prepare) +
              " for " +
              month(peak.month) +
              " (" +
              peak.hits +
              "/" +
              peak.years +
              " years)"}
        </p>
      )}
    </>
  );
}
