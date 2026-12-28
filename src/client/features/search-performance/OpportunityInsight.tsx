import { IntentLabel } from "@/client/components/optic";
import {
  formatCount,
  formatCtr,
  formatPosition,
  PageLink,
  type OpportunityRow,
} from "./SearchPerformanceColumns";

export function OpportunityInsight({ row }: { row: OpportunityRow }) {
  return (
    <section
      className="sp-breakdown sp-opportunity"
      aria-label="Keyword research"
    >
      <div className="sp-breakdown-head">
        <h3 className="o-sub-title">Keyword research · {row.priority}/100</h3>
        <IntentLabel intent={row.intent} />
      </div>
      <p>Topic · {row.topic}</p>
      <p>
        Best page · <PageLink url={row.page} />
        <span className="sp-page-evidence">
          {formatCount(row.impressions)} impressions · Position{" "}
          {formatPosition(row.position)}
        </span>
      </p>
      {row.ctr === null || row.peerCtr === null ? (
        <p>Too little data to compare CTR at this position.</p>
      ) : (
        <p>
          Best page CTR {formatCtr(row.ctr)} vs {formatCtr(row.peerCtr)} for
          other queries at a similar position.
          {row.lowCtr
            ? ` At that rate, the gap is about ${formatCount(row.gap ?? 0)} clicks. Compare the title and snippet with search intent.`
            : null}
        </p>
      )}
      {row.overlap ? (
        <p>
          Possible overlap with <PageLink url={row.overlap.page} />
          <span className="sp-page-evidence">
            {formatCount(row.overlap.impressions)} impressions · Position{" "}
            {formatPosition(row.overlap.position)}
          </span>
          Check whether the two pages serve different needs before combining
          content.
        </p>
      ) : null}
      <details>
        <summary>How we assess this query</summary>
        <p>
          Priority gives up to 40 points for impressions, 30 for ranking near
          the top and 30 for a CTR gap of at least three clicks. It helps order
          your review.
        </p>
        <p>
          CTR uses at least 100 impressions here and 500 across at least five
          other queries with the same rounded position. The comparison uses
          their combined clicks and impressions.
        </p>
        <p>
          Overlap flags two pages within three positions, each with at least 30
          impressions and at least a quarter of the other’s impressions. It
          cannot establish lost traffic.
        </p>
        <p>
          Topics use shared terms and landing pages. Intent is inferred from
          English and Chinese wording. Both are estimates within this filtered
          sample.
        </p>
      </details>
    </section>
  );
}
