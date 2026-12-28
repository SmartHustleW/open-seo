import { useDocuments, AuditEvidence } from "./AuditEvidence";
import type { TermCache } from "@/shared/editorial/hybridSearch";
import { answerResearch } from "@/shared/editorial/answerResearch";
import { AnswerReview } from "./AnswerReview";
import { useMemo, useState } from "react";
import { GraphIcon } from "@phosphor-icons/react";
import { toast } from "sonner";
import { Btn, GlassDialog, Seg, fmtInt } from "@/client/components/optic";
import { downloadFile } from "@/client/lib/download";
import {
  buildContentBrief,
  type BriefMap,
} from "@/shared/editorial/buildContentBrief";
import {
  analyzeTopic,
  originOf,
  semanticCorpus,
} from "@/shared/editorial/semanticAnalysis";
import {
  eligiblePages,
  parseSources,
  sources,
  type AuditPage,
} from "@/shared/editorial/semanticSource";
import { AddTasksButton } from "./AgentQueue";
import { Coverage, Graph, SearchResults } from "./SemanticDetails";

type Props = BriefMap & {
  projectId: string;
  auditId?: string;
  property: string;
  pages: AuditPage[];
  total: number;
};
type View = "coverage" | "search" | "graph" | "answers";

function Methods({ map }: { map: Props }) {
  return (
    <details className="sp-sem-help">
      <summary>Method and limits</summary>
      <p>
        Loaded {map.pages.length} of {map.total} audit URLs. Only successful
        indexable pages in this property and origin are searchable. URLs with
        parameters or conflicting canonicals are excluded.
      </p>
      <p>
        Coverage weights queries by impressions on their ranking page. A subject
        and its requested attribute must appear together in metadata or one body
        passage on an eligible page. Unverified queries are excluded. Read the
        page before concluding that an answer is missing.
      </p>
      <p>
        Salience combines 70% share of impressions among visible topics on this
        origin and 30% share of titles mentioning the subject. These editorial
        estimates do not measure Google authority or predict rankings.
      </p>
      <p>
        Overlaps use the second GSC URL flagged for comparable impressions and
        position. Shared intent means both pages match the wording. Check intent
        and canonical tags before consolidation.
      </p>
      <p>
        Hybrid scores combine 60% normalized BM25 and 40% cosine similarity of
        local TF-IDF concept vectors. Pages form the context vocabulary. Scores
        are relative to this query and sample.
      </p>
    </details>
  );
}

function SemanticDialog({
  map,
  close,
  cache,
}: {
  cache: TermCache;
  map: Props;
  close: () => void;
}) {
  const [topicId, setTopic] = useState(map.topics[0].id);
  const [view, setView] = useState<View>("coverage");
  const [search, setSearch] = useState("");
  const [extra, setExtra] = useState<ReturnType<typeof parseSources>>(
    () => new Map(),
  );
  const [language, setLanguage] = useState<"zh" | "en">(
    /\p{Script=Han}/u.test(map.topics[0].entity) ? "zh" : "en",
  );
  const topic = map.topics.find((t) => t.id === topicId) ?? map.topics[0];
  const origin = originOf(topic);
  const { property, pages, topics } = map;
  const saved = useDocuments(
    map.projectId,
    map.auditId,
    topics.flatMap((t) => t.branches.map((b) => b.page)),
  );
  const accepted = useMemo(
    () => eligiblePages(pages, property),
    [pages, property],
  );
  const inventory = useMemo(
    () => sources(accepted, extra, saved.data?.rows),
    [accepted, extra, saved.data],
  );
  const corpus = useMemo(
    () =>
      semanticCorpus(origin, topics, inventory, saved.data ? cache : undefined),
    [origin, topics, inventory, saved.data, cache],
  );
  const report = useMemo(
    () => analyzeTopic(topic, corpus, property),
    [topic, corpus, property],
  );
  const answers = useMemo(
    () => (view === "answers" ? answerResearch(topic, corpus) : undefined),
    [view, topic, corpus],
  );
  const conflicts = report.findings.filter((f) => f.competing);
  const gaps = report.findings.filter((f) => f.status === "Possible gap");
  function brief() {
    return buildContentBrief(
      { ...map, analysis: report, answers },
      { topic },
      language,
    );
  }
  function choose(id: string) {
    const next = topics.find((t) => t.id === id);
    if (!next) return;
    setTopic(id);
    setSearch("");
    setLanguage(/\p{Script=Han}/u.test(next.entity) ? "zh" : "en");
    setView("coverage");
  }
  async function load(file: File) {
    if (file.size > 4000000) {
      toast.error("Choose a file up to 4 MB.");
      return;
    }
    try {
      const data = parseSources(await file.text(), accepted, property);
      setExtra(data);
      toast.success("Imported " + data.size + " pages for this analysis");
    } catch {
      toast.error(
        "Check the JSON format and unique, eligible URLs. No changes made.",
      );
    }
  }
  function download() {
    if (answers) {
      downloadFile(
        JSON.stringify(
          { ...answers, period: map.range, auditDate: map.auditDate },
          null,
          2,
        ),
        "answer-research.json",
        "application/json",
      );
      return;
    }
    const data = {
      ...report.graph,
      period: map.range,
      auditDate: map.auditDate,
      origin,
      entity: report.entity?.name,
      salience: report.entity?.salience,
      coverage: report.coverage,
      matchedImpressions: report.covered,
      checkedImpressions: report.inspected,
      totalImpressions: report.total,
      links: report.links,
      queries: report.findings.map(({ signal, ...row }) => ({
        ...row,
        match: signal?.url,
        source: signal?.source,
      })),
    };
    downloadFile(
      JSON.stringify(data, null, 2),
      "topic-graph.json",
      "application/json",
    );
  }
  return (
    <GlassDialog
      title="Semantic analysis"
      size="wide"
      className="sp-sem"
      description="Review sampled demand, matching text and pages that rank for the same query."
      closeButton
      onClose={close}
      actions={
        <>
          <Seg<"en" | "zh">
            label="Brief language"
            size="sm"
            options={[
              { value: "en", label: "EN" },
              { value: "zh", label: "中文" },
            ]}
            value={language}
            onChange={setLanguage}
          />
          <AddTasksButton
            disabled={saved.isLoading}
            property={property}
            make={() => [brief().task]}
            onAdded={close}
          />
          <Btn size="sm" disabled={saved.isLoading} onClick={download}>
            {answers ? "Evidence JSON" : "Graph JSON"}
          </Btn>
          <Btn
            size="sm"
            variant="primary"
            disabled={saved.isLoading}
            onClick={() =>
              downloadFile(
                brief().markdown,
                "semantic-brief-" + language + ".md",
                "text/markdown",
              )
            }
          >
            Download brief
          </Btn>
        </>
      }
    >
      <div className="sp-brief-controls">
        <label>
          Topic
          <select value={topic.id} onChange={(e) => choose(e.target.value)}>
            {topics.map((t) => (
              <option key={t.id} value={t.id}>
                {t.entity} · {originOf(t)}
              </option>
            ))}
          </select>
        </label>
        <Seg<View>
          label="Analysis view"
          size="sm"
          options={[
            { value: "coverage", label: "Coverage" },
            { value: "search", label: "Search" },
            { value: "graph", label: "Graph" },
            { value: "answers", label: "AI search" },
          ]}
          value={view}
          onChange={setView}
        />
      </div>
      {!answers && (
        <div className="sp-sem-metrics">
          <div>
            <span>Text coverage</span>
            <b>{report.coverage === null ? "—" : report.coverage + "%"}</b>
          </div>
          <div>
            <span>Impressions</span>
            <b>{fmtInt(report.total)}</b>
          </div>
          <div>
            <span>Possible gaps</span>
            <b>{gaps.length}</b>
          </div>
          <div>
            <span>URL overlaps</span>
            <b>{conflicts.length}</b>
          </div>
        </div>
      )}
      <div
        key={topic.id + view}
        className="sp-sem-body"
        tabIndex={0}
        aria-label="Analysis results"
      >
        <p>
          {map.range.startDate} – {map.range.endDate} · {corpus.docs.size}{" "}
          eligible pages with text on this origin ·{" "}
          {map.auditDate ? "Audit " + map.auditDate : "No matching audit"}
        </p>
        <AuditEvidence query={saved} corpus={corpus} />
        {!corpus.docs.size && (
          <p role="status">
            No eligible text. Check the latest completed site audit before
            assessing gaps.
          </p>
        )}
        {view === "coverage" && (
          <Coverage
            report={report}
            onSearch={(query) => {
              setSearch(query);
              setView("search");
            }}
          />
        )}
        {view === "search" && (
          <SearchResults
            corpus={corpus}
            initial={search || topic.branches[0].query}
          />
        )}
        {view === "graph" && (
          <Graph corpus={corpus} report={report} choose={choose} />
        )}
        {answers ? (
          <AnswerReview data={answers} corpus={corpus} />
        ) : (
          <Methods map={map} />
        )}
      </div>
      <div className="sp-sem-input">
        <label className="sp-import-label">
          Import page text
          <input
            aria-label="Import page text"
            type="file"
            accept=".json,application/json"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void load(file);
            }}
          />
        </label>
        {extra.size > 0 && (
          <Btn variant="quiet" size="sm" onClick={() => setExtra(new Map())}>
            Clear {extra.size} imported
          </Btn>
        )}
        <details>
          <summary>JSON format</summary>
          <p>
            Use an array of unique audited URLs with optional text and outgoing
            links. Optional schemaTypes lists up to 32 type names from the page.
            Up to 4 MB and 20,000 characters per page. Only supply links when
            the list is complete. Raw text stays in this dialog.
          </p>
          <pre>
            {JSON.stringify(
              [
                {
                  url:
                    corpus.docs.keys().next().value ?? "https://example.com/",
                  text: "Page content",
                  schemaTypes: ["Article"],
                  links: ["/guide"],
                },
              ],
              null,
              2,
            )}
          </pre>
        </details>
      </div>
    </GlassDialog>
  );
}

export function SemanticButton({
  map,
  disabled,
}: {
  map: Props;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [cache] = useState<TermCache>(() => new Map());
  return (
    <>
      <Btn
        size="sm"
        disabled={disabled || !map.topics.length}
        onClick={() => setOpen(true)}
      >
        <GraphIcon aria-hidden /> Semantic analysis
      </Btn>
      {open && map.topics.length > 0 && (
        <SemanticDialog
          key={JSON.stringify([
            map.property,
            map.auditId,
            map.auditDate,
            map.range,
          ])}
          cache={cache}
          map={map}
          close={() => setOpen(false)}
        />
      )}
    </>
  );
}
