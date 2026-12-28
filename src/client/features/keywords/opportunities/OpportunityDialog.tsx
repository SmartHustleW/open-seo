import { useMemo, useState, useRef } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Btn, GlassDialog } from "@/client/components/optic";
import {
  loadKeywordOpportunities,
  reviewKeywordOpportunity,
} from "@/serverFunctions/keywordOpportunities";
import { actions } from "@/shared/keyword-opportunities";
import { normalizeKeyword } from "@/shared/keyword-text";
import { csvBytes } from "../trends/readTrends";
import {
  rankOpportunities,
  readAdsPlan,
  readTrendSignals,
  type Imports,
  type Snapshot,
  type Opportunity,
} from "./scoring";
import { TopicMapDialog } from "./TopicMapDialog";
import { EvidencePanel } from "./EvidencePanel";

type Review = Awaited<ReturnType<typeof reviewKeywordOpportunity>>;
type Props = { projectId: string; onClose: () => void };
const states = {
  disconnected: "Connect GSC in GSC Insights to see matching pages.",
  unavailable: "GSC unavailable. Reopen to retry.",
  unsupported: "GSC country unavailable.",
  ready: "",
};

function download(
  rows: Opportunity[],
  snapshot: Snapshot,
  reviews: Map<string, Review>,
) {
  const { market, asOf, gsc } = snapshot;
  const file = {
    version: 1,
    asOf,
    market,
    gsc: {
      status: gsc.status,
      startDate: gsc.startDate,
      endDate: gsc.endDate,
      truncated: gsc.truncated,
    },
    rows: rows.map((row) => ({
      ...row,
      actionLabel: actions[row.action],
      review: reviews.get(row.keyword) ?? null,
    })),
  };
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(file, null, 2)], { type: "application/json" }),
  );
  link.download = "keyword-opportunities.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function OpportunityDialog({ projectId, onClose }: Props) {
  const snapshot = useQuery({
    queryKey: ["keyword-opportunities", projectId],
    queryFn: () => loadKeywordOpportunities({ data: { projectId } }),
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
  });
  if (!snapshot.data)
    return (
      <GlassDialog title="Keyword opportunities" closeButton onClose={onClose}>
        {snapshot.isError ? (
          <p role="alert">
            Could not load project data. Close and reopen to retry.
          </p>
        ) : (
          <p role="status">Reading saved terms and Search Console…</p>
        )}
      </GlassDialog>
    );
  return (
    <Opportunities
      projectId={projectId}
      snapshot={snapshot.data}
      onClose={onClose}
    />
  );
}

function Opportunities({
  projectId,
  snapshot,
  onClose,
}: Props & { snapshot: Snapshot }) {
  const { market, gsc, saved } = snapshot;
  const [imports, setImports] = useState<Imports>({ ads: [], trends: [] });
  const [showMap, setShowMap] = useState(false);
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const [query, setQuery] = useState("");
  const [action, setAction] = useState("");
  const [active, setActive] = useState("");
  const [limit, setLimit] = useState(25);
  const [reviews, setReviews] = useState(new Map<string, Review>());
  const ads = useRef<HTMLInputElement>(null);
  const trends = useRef<HTMLInputElement>(null);
  const rows = useMemo(
    () => rankOpportunities(snapshot, imports),
    [snapshot, imports],
  );
  const filtered = rows.filter(
    (row) =>
      (!action || action === row.action) &&
      row.keyword.includes(normalizeKeyword(query)),
  );
  const review = useMutation({
    mutationFn: ({ keyword, score, action: next, gsc: match }: Opportunity) =>
      reviewKeywordOpportunity({
        data: { projectId, keyword, score, action: next, hasPage: !!match },
      }),
    onSuccess: (data, row) =>
      setReviews((old) => new Map(old).set(row.keyword, data)),
    retry: false,
    gcTime: 0,
  });
  const busy = reading || review.isPending;
  function update(next: Imports) {
    setImports(next);
    setReviews(new Map());
    review.reset();
    setError("");
    setActive("");
    setLimit(25);
    setQuery("");
    setAction("");
  }
  async function load(file: File, kind: keyof Imports) {
    setReading(true);
    try {
      if (file.size > csvBytes) throw new Error("Choose a file up to 1 MB.");
      const text = await file.text();
      update(
        kind === "ads"
          ? { ...imports, ads: readAdsPlan(text, market) }
          : { ...imports, trends: readTrendSignals(text, snapshot) },
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read the file.");
    } finally {
      setReading(false);
    }
  }
  if (showMap)
    return (
      <TopicMapDialog
        projectId={projectId}
        snapshot={snapshot}
        rows={filtered}
        onBack={() => setShowMap(false)}
      />
    );
  return (
    <GlassDialog
      title="Keyword opportunities"
      closeButton
      onClose={onClose}
      size="wide"
      className="ko-dialog"
      busy={busy}
      description={
        market.country + " · " + market.languageCode + " · Project market"
      }
      actions={
        <>
          <Btn
            disabled={busy || !filtered.length}
            onClick={() => setShowMap(true)}
          >
            Topical map
          </Btn>
          <Btn
            variant="primary"
            disabled={!filtered.length || busy}
            onClick={() => download(filtered, snapshot, reviews)}
          >
            Export {filtered.length} as JSON
          </Btn>
        </>
      }
    >
      <div className="ko-body">
        <div className="ko-source">
          <div>
            <strong>
              {saved.length} saved · {gsc.rows.length} GSC matches
            </strong>
            <p>
              {gsc.status === "ready"
                ? gsc.startDate +
                  " – " +
                  gsc.endDate +
                  " · " +
                  (gsc.truncated ? "Limited sample" : "Web search")
                : states[gsc.status]}
            </p>
          </div>
          <div className="ko-buttons">
            {(["ads", "trends"] as const).map((kind) => {
              const ref = kind === "ads" ? ads : trends;
              const title = kind === "ads" ? "Ads JSON" : "Trends CSV";
              return (
                <div key={kind}>
                  <input
                    type="file"
                    hidden
                    ref={ref}
                    aria-label={title}
                    accept={kind === "ads" ? ".json" : ".csv"}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (file) void load(file, kind);
                    }}
                  />
                  <Btn
                    size="sm"
                    disabled={busy}
                    onClick={() => ref.current?.click()}
                  >
                    {imports[kind].length
                      ? "Replace " + title + " · " + imports[kind].length
                      : "Add " + title}
                  </Btn>
                </div>
              );
            })}
            {(imports.ads.length > 0 || imports.trends.length > 0) && (
              <Btn
                size="sm"
                variant="quiet"
                disabled={busy}
                onClick={() => update({ ads: [], trends: [] })}
              >
                Clear files
              </Btn>
            )}
          </div>
        </div>
        <p>
          Use a Google Ads planner export and a country-specific Trends
          timeline. Files stay in this window. Changing files clears AI reviews.
        </p>
        {error && <p role="alert">{error}</p>}
        <div className="ko-tools">
          <input
            className="o-input"
            aria-label="Filter keywords"
            placeholder="Filter keywords"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setLimit(25);
            }}
          />
          <select
            className="o-input"
            aria-label="Filter action"
            value={action}
            onChange={(e) => {
              setAction(e.target.value);
              setLimit(25);
            }}
          >
            <option value="">All actions</option>
            {Object.entries(actions).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <details className="ko-help">
          <summary>How scores work</summary>
          <p>
            Up to 30 points for monthly demand, 30 for GSC visibility and
            proximity to the top three, 20 for low organic difficulty and 20 for
            rising or seasonal interest. Missing factors earn no points. Compare
            similar coverage. Scores help prioritize research and cannot predict
            rankings.
          </p>
          <p>
            We use the latest 200 saved terms and up to 250 best pages by query
            from 2,500 GSC rows. An absent match does not prove a page is
            missing. GSC and Trends use country, without a language filter.
          </p>
        </details>
        {!filtered.length ? (
          <p role="status">
            {rows.length
              ? "No matching keywords. Try a wider filter."
              : "Save keywords in this market or import an Ads plan to start."}
          </p>
        ) : (
          <div className="ko-list">
            <div className="ko-grid ko-head">
              <span>Keyword · {filtered.length}</span>
              <span>Monthly</span>
              <span>Position</span>
              <span>Next step</span>
              <span>Score</span>
            </div>
            {filtered.slice(0, limit).map((row) => {
              const open = active === row.keyword;
              const result = reviews.get(row.keyword);
              const current = review.variables?.keyword === row.keyword;
              return (
                <div className="ko-entry" key={row.keyword}>
                  <button
                    type="button"
                    className="ko-grid"
                    aria-expanded={open}
                    onClick={() => setActive(open ? "" : row.keyword)}
                  >
                    <strong>{row.keyword}</strong>
                    <span>
                      <small>Monthly </small>
                      {row.volume?.toLocaleString("en") ?? "—"}
                    </span>
                    <span>
                      <small>Rank </small>
                      {row.gsc?.position.toFixed(1) ?? "—"}
                    </span>
                    <span>{actions[row.action]}</span>
                    <b>{row.score ?? "—"}</b>
                  </button>
                  {open && (
                    <div className="ko-detail">
                      <EvidencePanel row={row} />
                      {result ? (
                        <div className="ko-review" role="status">
                          <strong>AI review</strong>
                          <p>{result.intent}</p>
                          <p>{result.nextStep}</p>
                          <p>{result.check}</p>
                        </div>
                      ) : (
                        <div className="ko-review">
                          <p>
                            Optional paid review sends this keyword, project
                            market, score, action and whether a page matched to
                            your configured AI provider.
                          </p>
                          <Btn
                            size="sm"
                            disabled={busy || row.keyword.length > 256}
                            pending={current && review.isPending}
                            onClick={() => review.mutate(row)}
                          >
                            Review with AI
                          </Btn>
                          {current && review.isError && (
                            <p role="alert">
                              Review failed. Check your AI configuration and
                              usage credits before retrying.
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            {filtered.length > limit && (
              <Btn
                size="sm"
                variant="quiet"
                onClick={() => setLimit(limit + 25)}
              >
                Show more
              </Btn>
            )}
          </div>
        )}
      </div>
    </GlassDialog>
  );
}
