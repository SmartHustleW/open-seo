import { clickBreakdown } from "./decomposeClicks";
import { ClickChange, type Totals } from "./metrics";

function nextCheck({
  impressions,
  ctr,
}: NonNullable<ReturnType<typeof clickBreakdown>>) {
  if (ctr < 0 && impressions > 0)
    return "Impressions rose while CTR fell. Check whether the extra impressions came from a different audience.";
  if (impressions < 0 && ctr > 0)
    return "CTR rose while impressions fell. Compare countries and devices to locate the drop in visibility.";
  if (ctr < 0 && impressions < 0)
    return "Both measures fell. Check where impressions dropped and compare the search results for those pages.";
  if (ctr < 0)
    return "CTR fell. Compare how your pages appear in search results and check whether they match search intent.";
  if (impressions < 0)
    return "Impressions fell. Compare visibility across dates and countries before changing content.";
  if (ctr > 0 && impressions > 0)
    return "Both measures rose. Check when the gains began and compare them with recent page updates.";
  if (ctr > 0)
    return "CTR rose. Review which search results earned a higher share of clicks.";
  if (impressions > 0)
    return "Impressions rose. Check where your pages gained visibility.";
  return "Clicks held steady. Compare the daily trends to check for changes within the period.";
}

export function ClickBreakdown({
  totals,
  prevTotals,
}: {
  totals: Totals;
  prevTotals: Totals;
}) {
  const change = clickBreakdown(totals, prevTotals);
  return (
    <section className="sp-breakdown" aria-label="SEO Intelligence">
      <div className="sp-breakdown-head">
        <h3 className="o-sub-title">SEO Intelligence</h3>
        {change ? (
          <span>
            Click change <ClickChange change={change.net} />
          </span>
        ) : null}
      </div>
      {change ? (
        <>
          <div className="sp-breakdown-values">
            <span>
              Impression effect (est. clicks){" "}
              <ClickChange change={change.impressions} />
            </span>
            <span>
              CTR effect (est. clicks) <ClickChange change={change.ctr} />
            </span>
          </div>
          <p>{nextCheck(change)}</p>
          <details>
            <summary>How the estimates work</summary>
            <p>
              We multiply the change in impressions by the average CTR of the
              two periods, and the change in CTR by their average impressions.
              We round to whole clicks. This splits the net change without
              establishing its cause.
            </p>
          </details>
        </>
      ) : (
        <p>
          Search Console reported no impressions for the{" "}
          {totals.impressions > 0 ? "previous" : "current"} period. Choose dates
          with impressions in both periods to compare click changes.
        </p>
      )}
    </section>
  );
}

export function ClickBreakdownLoading() {
  return (
    <div className="sp-breakdown" aria-hidden>
      {[180, 265, 220, 145].map((width) => (
        <span
          className="o-ghost"
          key={width}
          style={{ width, maxWidth: "100%" }}
        />
      ))}
    </div>
  );
}
