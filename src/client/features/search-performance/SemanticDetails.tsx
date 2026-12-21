import { useMemo, useState } from "react";
import { Btn, fmtInt } from "@/client/components/optic";
import {
  type Analysis,
  type semanticCorpus,
} from "@/shared/editorial/semanticAnalysis";
import { tokens } from "@/shared/editorial/hybridSearch";
import { PageLink } from "./SearchPerformanceColumns";

type Corpus = ReturnType<typeof semanticCorpus>;
type Finding = Analysis["findings"][number];

export function Coverage({
  report,
  onSearch,
}: {
  report: Analysis;
  onSearch: (query: string) => void;
}) {
  return (
    <>
      <div className="sp-sem-head">
        <b>Query evidence</b>
        <span>
          {fmtInt(report.covered)} of {fmtInt(report.inspected)} checked
          impressions matched
        </span>
      </div>
      {report.findings.map((row) => (
        <div className="sp-sem-finding" key={row.query}>
          <div className="sp-sem-head">
            <button
              type="button"
              onClick={() => onSearch(row.query)}
              title="Find related pages"
            >
              {row.query}
            </button>
            <span data-evidence={row.status}>{row.status}</span>
          </div>
          <p>
            {row.attribute} · {fmtInt(row.impressions)} impressions · Position{" "}
            {row.position.toFixed(1)} {row.url && <PageLink url={row.url} />}
          </p>
          {row.signal ? (
            <p>
              {row.signal.source} · <PageLink url={row.signal.url} />{" "}
              {row.signal.text}
            </p>
          ) : (
            <p>
              {row.status === "Unverified"
                ? "Check the URL, audit status and available text."
                : "Read the page for a missing answer before commissioning new content."}
            </p>
          )}
          {row.competing && (
            <p className="sp-sem-risk">
              {row.competing.risk} · <PageLink url={row.competing.url} /> ·{" "}
              {fmtInt(row.competing.impressions)} impressions · Position{" "}
              {row.competing.position.toFixed(1)}
            </p>
          )}
        </div>
      ))}
      <b>Internal links to verify</b>
      {!report.links.length && (
        <p>
          No distinct eligible target to suggest. Known links and shared-intent
          pairs are excluded.
        </p>
      )}
      {report.links.map((link) => (
        <p key={link.to}>
          <PageLink url={link.from} /> → <PageLink url={link.to} /> · “
          {link.anchor}” ·{" "}
          {link.checked ? "Absent from imported links" : "Check existing links"}
        </p>
      ))}
    </>
  );
}

function bestExcerpt(passages: string[], matched: string[]) {
  let excerpt = "";
  let best = 0;
  for (const passage of passages) {
    const terms = new Set(tokens(passage));
    const score = matched.filter((term) => terms.has(term)).length;
    if (score > best) {
      best = score;
      excerpt = passage;
    }
    if (best === matched.length) break;
  }
  return excerpt;
}

export function SearchResults({
  corpus,
  initial,
}: {
  corpus: Corpus;
  initial: string;
}) {
  const [text, setText] = useState(initial);
  const [term, setTerm] = useState(initial);
  const hits = useMemo(
    () =>
      corpus
        .search(term)
        .slice(0, 8)
        .map((hit) => ({
          ...hit,
          excerpt: bestExcerpt(hit.page.passages, hit.matched),
        })),
    [corpus, term],
  );
  return (
    <>
      <form
        className="sp-sem-form"
        onSubmit={(e) => {
          e.preventDefault();
          setTerm(text.trim());
        }}
      >
        <input
          aria-label="Search audited text"
          placeholder="Search audited text"
          value={text}
          maxLength={220}
          onChange={(e) => setText(e.target.value)}
        />
        <Btn type="submit" size="sm" disabled={!text.trim()}>
          Search pages
        </Btn>
      </form>
      <p>
        Top matches for “{term}” · BM25 and local context vectors. A related
        page can lack a literal match.
      </p>
      {!hits.length && <p>No related text was found in this audit sample.</p>}
      {hits.map((hit) => (
        <div className="sp-sem-finding" key={hit.page.url}>
          <div className="sp-sem-head">
            <b>{hit.page.title || "Untitled"}</b>
            <span>Hybrid {hit.score.toFixed(2)}</span>
          </div>
          <PageLink url={hit.page.url} />
          <p>
            BM25 {hit.bm25.toFixed(2)} · Cosine {hit.cosine.toFixed(2)} ·{" "}
            {hit.matched.join(", ") || "Context only"}
          </p>
          <p>
            {hit.excerpt ? "Passage · " + hit.excerpt : hit.page.description}
          </p>
        </div>
      ))}
    </>
  );
}

function Relations({ row }: { row: Finding }) {
  return (
    <div className="sp-sem-edges">
      <p>Ranks {row.url ? <PageLink url={row.url} /> : "—"}</p>
      {row.signal && (
        <p>
          Text match <PageLink url={row.signal.url} />
        </p>
      )}
      {row.competing && (
        <p>
          Also ranks <PageLink url={row.competing.url} />
        </p>
      )}
    </div>
  );
}

export function Graph({
  report,
  corpus,
  choose,
}: {
  report: Analysis;
  corpus: Corpus;
  choose: (id: string) => void;
}) {
  return (
    <>
      <div className="sp-sem-head">
        <b>{report.entity?.name} · Relationships</b>
        <span>
          {report.graph.nodes.length} nodes · {report.graph.edges.length} edges
        </span>
      </div>
      <div className="sp-sem-tree">
        {report.findings.map((row) => (
          <div key={row.query}>
            <div>
              <b>{row.attribute}</b>
              <p>{row.query}</p>
            </div>
            <Relations row={row} />
          </div>
        ))}
      </div>
      {report.links.map((link) => (
        <p key={link.to}>
          Suggested link · <PageLink url={link.from} /> →{" "}
          <PageLink url={link.to} />
        </p>
      ))}
      <b>Entity candidates on this origin</b>
      <p>Grouped query subjects ranked by sampled demand and title mentions.</p>
      {corpus.entities.map((entity) => (
        <div className="sp-sem-entity" key={entity.id}>
          <button type="button" onClick={() => choose(entity.id)}>
            {entity.name}
          </button>
          <span>
            {(100 * entity.demand).toFixed(1)}% demand · {entity.titles} titles
          </span>
          <span>Salience {entity.salience ?? "—"}</span>
        </div>
      ))}
    </>
  );
}
