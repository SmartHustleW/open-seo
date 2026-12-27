import { keys } from "remeda";
import { useState, type ReactNode } from "react";
import { Btn, fmtInt } from "@/client/components/optic";
import type {
  loadEmdashReport,
  getEmdashAdvice,
} from "@/serverFunctions/emdash";
import { safeHttpUrl } from "@/shared/safe-url";

export type Report = Extract<
  Awaited<ReturnType<typeof loadEmdashReport>>,
  { status: "ready" }
>;
export type Page = Report["pages"][number];
export type Advice = Awaited<ReturnType<typeof getEmdashAdvice>>;
const descriptions = {
  Queue:
    "Review higher scores first. Click decline adds 40 points, shared queries 30, low CTR 20 and age 10.",
  Pages:
    "Published pages ordered by priority. A dash means the URL had no matching row in the sample.",
  Overlap:
    "Each page received at least 10 impressions for the same query. Compare intent before merging pages.",
  Links:
    "These titles appear in the source text without a detected link to the target. Verify the anchor in context.",
  Gaps: "Saved phrases missing from the indexed text, ordered by monthly volume. Check synonyms and incomplete pages.",
  Entities:
    "Candidate topics from titles, headings, saved phrases and queries shared across pages. Select a topic to inspect its pages.",
};
type View = keyof typeof descriptions;
function Url({ url }: { url: string }) {
  const href = safeHttpUrl(url);
  return href ? (
    <a href={href} rel="noreferrer" target="_blank">
      {href}
    </a>
  ) : null;
}
function Info({ report: r }: { report: Report }) {
  const { gsc } = r;
  const messages = {
    ready:
      "GSC · " +
      gsc.previousRange.startDate +
      " – " +
      gsc.previousRange.endDate +
      " → " +
      gsc.range.startDate +
      " – " +
      gsc.range.endDate,
    disconnected: "Connect Search Console to compare performance.",
    unmapped:
      "Set EMDASH_PUBLIC_PATTERN for Search Console and internal links.",
    outside:
      "The public URLs fall outside the connected Search Console property.",
    unavailable:
      "Search Console unavailable. Review the connection and try again.",
  };
  const partial = r.pages.filter((p) => p.partial).length;
  const matched = r.pages.filter((p) => p.recent).length;
  return (
    <div className="em-info">
      <strong>{messages[gsc.status]}</strong>
      <p>
        {gsc.status === "ready" && matched + " current matches · "}
        {r.saved ?? "Unavailable"} saved keywords · {r.unmapped} unmapped ·{" "}
        {partial} partial · {r.skipped} skipped
      </p>
      {r.truncated && (
        <p role="alert">
          Incomplete CMS sample. The reader stops after 10 batches or a repeated
          cursor.
        </p>
      )}
      {gsc.truncated && (
        <p>Search Console reached the 5,000 row sample limit.</p>
      )}
      {r.pages.length === 0 && (
        <p>
          No usable published pages. Check the collection, title and Portable
          Text field mapping.
        </p>
      )}
    </div>
  );
}
function PageCard({
  page: p,
  review,
  onReview,
}: {
  page: Page;
  review?: Advice;
  onReview: () => void;
}) {
  const ctr = p.recent?.impressions
    ? ((p.recent.clicks / p.recent.impressions) * 100).toFixed(2) + "%"
    : "—";
  return (
    <article className="em-card">
      <div className="tm-bar">
        <strong>{p.title}</strong>
        <b>Priority {p.priority}</b>
      </div>
      {p.url ? <Url url={p.url} /> : <p>No unique public URL</p>}
      <p>
        {p.updatedAt ?? "Date unknown"}
        {p.locale && " · " + p.locale}
        {p.partial && " · Partial text"}
        {p.pending && " · Pending revision"}
      </p>
      <div className="em-metrics">
        <div>
          Clicks
          <strong>
            {p.prior ? fmtInt(p.prior.clicks) : "—"} →{" "}
            {p.recent ? fmtInt(p.recent.clicks) : "—"}
          </strong>
        </div>
        <div>
          Impressions
          <strong>
            {p.prior ? fmtInt(p.prior.impressions) : "—"} →{" "}
            {p.recent ? fmtInt(p.recent.impressions) : "—"}
          </strong>
        </div>
        <div>
          Current CTR<strong>{ctr}</strong>
        </div>
      </div>
      {p.reasons.length > 0 && <strong>{p.reasons.join(" · ")}</strong>}
      <p>{p.action}</p>
      <div className="tm-bar">
        <details>
          <summary>Page evidence</summary>
          <p>
            Queries by impressions ·{" "}
            {p.queries
              .map((q) => q.query + " (" + fmtInt(q.impressions) + ")")
              .join(", ") || "—"}
          </p>
          <p>Topics · {p.entities.join(", ") || "—"}</p>
          <p>Headings · {p.headings.join(" / ") || "—"}</p>
        </details>
        {!review && (
          <Btn size="sm" onClick={onReview}>
            AI review
          </Btn>
        )}
      </div>
      {review && (
        <div className="ko-review">
          <strong>AI review · Verify before editing</strong>
          <p>{review.intent}</p>
          <strong>{review.nextStep}</strong>
          <p>{review.check}</p>
        </div>
      )}
    </article>
  );
}
type Props = {
  report: Report;
  reviews: Map<string, Advice>;
  onReview: (page: Page) => void;
};
export function ReportViews({ report: r, reviews, onReview }: Props) {
  const [view, setView] = useState<View>("Queue");
  const [filter, setFilter] = useState("");
  const [limit, setLimit] = useState(20);
  const [topic, setTopic] = useState("");
  function open(next: View, value = "") {
    setView(next);
    setTopic(value);
    setFilter("");
    setLimit(20);
  }
  const term = filter.trim().toLowerCase();
  const queue = r.pages.filter((p) => p.priority > 0);
  const lists = {
    Queue: queue,
    Pages: topic ? r.pages.filter((p) => p.entities.includes(topic)) : r.pages,
    Overlap: r.conflicts,
    Links: r.links,
    Gaps: r.gaps,
    Entities: r.entities,
  };
  function rows<T>(items: T[], render: (item: T) => ReactNode) {
    const matches = term
      ? items.filter((item) =>
          JSON.stringify(item).toLowerCase().includes(term),
        )
      : items;
    return (
      <>
        {matches.length === 0 && (
          <p>
            {term
              ? "No matching entries."
              : view === "Overlap" && r.gsc.status !== "ready"
                ? "Shared queries require matched Search Console data."
                : view === "Gaps" && !r.saved
                  ? "Save keywords for the project market to check coverage."
                  : "No entries in this sample."}
          </p>
        )}
        {matches.slice(0, limit).map(render)}
        {matches.length > limit && (
          <Btn onClick={() => setLimit(limit + 20)}>
            Show more ({matches.length - limit} remaining)
          </Btn>
        )}
      </>
    );
  }
  function results() {
    switch (view) {
      case "Pages":
      case "Queue":
        return rows(lists[view], (p) => (
          <PageCard
            key={p.id}
            page={p}
            review={reviews.get(p.id)}
            onReview={() => onReview(p)}
          />
        ));
      case "Overlap":
        return rows(r.conflicts, (c) => (
          <article key={c.query} className="em-card">
            <strong>
              {c.query} · {fmtInt(c.impressions)} page impressions
            </strong>
            {c.pages.map((p) => (
              <p key={p.url}>
                {fmtInt(p.impressions)} · <Url url={p.url} />
              </p>
            ))}
          </article>
        ));
      case "Links":
        return rows(r.links, (l) => (
          <article key={l.from + " " + l.to} className="em-card">
            <strong>{l.anchor}</strong>
            <p>
              From · <Url url={l.from} />
            </p>
            <p>
              To · <Url url={l.to} />
            </p>
          </article>
        ));
      case "Gaps":
        return rows(r.gaps, (g) => (
          <div key={g.keyword} className="tm-task">
            <strong>{g.keyword}</strong>
            <span>
              {g.volume === null
                ? "Unknown volume"
                : fmtInt(g.volume) + " / month"}
            </span>
          </div>
        ));
      case "Entities":
        return rows(r.entities, (e) => (
          <div key={e.label} className="tm-task">
            <strong>{e.label}</strong>
            <Btn size="sm" onClick={() => open("Pages", e.label)}>
              {e.pages} pages
            </Btn>
          </div>
        ));
    }
  }
  return (
    <>
      <Info report={r} />
      <div className="em-nav" role="group" aria-label="Report views">
        {keys(descriptions).map((name) => (
          <button
            key={name}
            type="button"
            aria-pressed={view === name}
            onClick={() => open(name)}
          >
            <strong>{fmtInt(lists[name].length)}</strong>
            {name}
          </button>
        ))}
      </div>
      {topic && (
        <div className="tm-bar">
          <strong>{topic}</strong>
          <Btn size="sm" onClick={() => open("Pages")}>
            All pages
          </Btn>
        </div>
      )}
      <p>{descriptions[view]}</p>
      <input
        className="o-input"
        aria-label="Filter entries"
        placeholder={"Filter " + view.toLowerCase()}
        value={filter}
        onChange={(e) => {
          setFilter(e.target.value);
          setLimit(20);
        }}
      />
      {results()}
    </>
  );
}
