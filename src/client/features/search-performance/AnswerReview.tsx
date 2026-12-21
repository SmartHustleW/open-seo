import { useState } from "react";
import { fmtInt } from "@/client/components/optic";
import { checks } from "@/shared/editorial/answerBrief";
import type {
  AnswerReport,
  Candidate,
} from "@/shared/editorial/answerResearch";
import type { semanticCorpus } from "@/shared/editorial/semanticAnalysis";
import { PageLink } from "./SearchPerformanceColumns";

type Corpus = ReturnType<typeof semanticCorpus>;
function Evidence({ hit, corpus }: { hit: Candidate; corpus: Corpus }) {
  const review = checks(hit, false);
  return (
    <div className="sp-sem-finding">
      <div className="sp-sem-head">
        <PageLink url={hit.url} />
        <span>
          Passage {hit.number} · BM25 {hit.bm25.toFixed(2)}
        </span>
      </div>
      <blockquote>
        {corpus.docs.get(hit.url)?.passages[hit.number - 1]}
      </blockquote>
      <p>
        {review.markers} · {review.similarity}
      </p>
      {hit.closest && (
        <details className="sp-sem-help">
          <summary>Compare wording · Passage {hit.closest.number}</summary>
          <PageLink url={hit.closest.url} />
          <blockquote>
            {corpus.docs.get(hit.closest.url)?.passages[hit.closest.number - 1]}
          </blockquote>
        </details>
      )}
      <p>
        <b>Verify</b> · {review.action}
      </p>
      <p>
        <b>Structured data</b> · {review.markup}
      </p>
    </div>
  );
}

export function AnswerReview({
  data,
  corpus,
}: {
  data: AnswerReport;
  corpus: Corpus;
}) {
  const [selected, select] = useState(0);
  const active = data.questions[selected] ?? data.questions[0];
  const observed = data.questions.filter((q) => q.impressions !== null);
  const matched = data.questions.filter((q) => q.candidates.length);
  return (
    <>
      <div className="sp-sem-head">
        <b>Query fan-out</b>
        <span>
          {observed.length} of {data.observedTotal} GSC queries ·{" "}
          {data.questions.length - observed.length} suggested
        </span>
      </div>
      <p>
        Suggestions are research prompts. Only GSC rows have measured
        impressions.
      </p>
      {data.passages === 0 ? (
        <p role="status" className="sp-answer-notice">
          Import page text below to find citation candidates. Titles and
          descriptions alone cannot support a claim.
        </p>
      ) : (
        <p role="status">
          Matched {matched.length} of {data.questions.length} queries across{" "}
          {fmtInt(data.passages)} of {fmtInt(data.totalPassages)} imported
          passages.
        </p>
      )}
      <div className="sp-answer-layout">
        <div
          className="sp-answer-queries"
          role="group"
          aria-label="Research queries"
        >
          {data.questions.map((q, i) => (
            <button
              type="button"
              key={q.query}
              aria-pressed={q === active}
              onClick={() => select(i)}
            >
              {q.query}
              <span>
                {q.impressions === null
                  ? "Suggested"
                  : "GSC · " + fmtInt(q.impressions)}
                {data.passages > 0 &&
                  " · " +
                    q.candidates.length +
                    (q.candidates.length === 1 ? " match" : " matches")}
              </span>
            </button>
          ))}
        </div>
        <div className="sp-answer-detail">
          <div className="sp-sem-head">
            <b>{active.query}</b>
            <span>{active.intent}</span>
          </div>
          {active.candidates.map((hit) => (
            <Evidence key={hit.url} hit={hit} corpus={corpus} />
          ))}
          {data.passages === 0 ? (
            <p>
              Waiting for imported text. Use a separate line for each paragraph.
            </p>
          ) : (
            !active.candidates.length && (
              <p>
                No qualifying passage in this sample. Check the full page and
                other ways readers describe the topic before adding content.
              </p>
            )
          )}
        </div>
      </div>
      <details className="sp-sem-help">
        <summary>How to read citation candidates</summary>
        <p>
          Up to six priority queries and three suggested angles. Each candidate
          must mention the subject and match the intent wording in one imported
          segment with at least two distinct terms beyond the subject. BM25
          ranks up to three distinct page excerpts per query. Passage numbers
          start at one on each page.
        </p>
        <p>
          Only the first 12,000 segments on this origin are searched. URL, year,
          quantity and method markers are clues. Check each claim and its source
          manually. These results cannot predict AI citations.
        </p>
        <p>
          Wording overlap compares three-token phrases with the closest passage
          on another imported page mentioning the subject. At 70% or higher,
          review repetition. Different wording alone cannot establish
          information gain.
        </p>
        <p>
          Reported schema types guide manual checks. Markup must reflect visible
          content. No special AI markup is required. While this tab is selected,
          the brief includes the top lead per query and omits imported text.
        </p>
      </details>
    </>
  );
}
