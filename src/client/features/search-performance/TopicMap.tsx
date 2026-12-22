import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  CaretRightIcon,
  DownloadSimpleIcon,
  TreeStructureIcon,
} from "@phosphor-icons/react";
import { Btn, fmtInt, Spinner, Switch } from "@/client/components/optic";
import { exportRows } from "@/client/lib/exportRows";
import { getAuditHistory, getAuditPages } from "@/serverFunctions/audit";
import { AuditStatus } from "@/shared/audit-status";
import { safeHostname } from "@/shared/safe-url";
import { AUDIT_ROWS_MAX_PAGE_SIZE } from "@/types/schemas/audit";
import { buildTopicMap } from "@/shared/editorial/buildTopicMap";
import { BriefContext, ContentBriefButton } from "./ContentBrief";
import { AddTasksButton } from "./AgentQueue";
import { buildContentBrief } from "@/shared/editorial/buildContentBrief";
import { CompetitorMap } from "./CompetitorMap";
import { SemanticButton } from "./SemanticAnalysis";
import { PageLink, type OpportunityRow } from "./SearchPerformanceColumns";
import type { DetailSelection } from "./searchPerformanceQueries";

type Topic = ReturnType<typeof buildTopicMap>[number];
type Open = (selection: DetailSelection) => void;

function exportPlan(topics: Topic[], auditDate: string | null) {
  return exportRows({
    feature: "search_performance",
    format: "csv",
    filename: "topic-map",
    headers: [
      "Entity",
      "Topic query",
      "Pillar candidate",
      "Attribute",
      "Query",
      "Priority",
      "Impressions",
      "Ranking page",
      "Audit date",
      "Page title",
      "Coverage signal",
      "Other matching URL",
      "Action",
      "Link from",
      "Link to",
      "Suggested anchor",
    ],
    rows: topics.flatMap((topic) =>
      topic.branches.map((row) => {
        const anchor = row.key ? topic.links.get(row.key) : undefined;
        const link = anchor === row.query;
        return [
          topic.entity,
          row.topic,
          topic.pillar,
          row.attribute,
          row.query,
          row.priority,
          row.impressions,
          row.key,
          auditDate,
          row.title,
          row.status,
          row.alternative,
          row.action,
          link ? topic.pillar : null,
          link ? row.key : null,
          link ? anchor : null,
        ];
      }),
    ),
  });
}

function TopicTree({
  topic,
  first,
  onOpen,
}: {
  topic: Topic;
  first: boolean;
  onOpen: Open;
}) {
  return (
    <details className="sp-topic" open={first}>
      <summary>
        <CaretRightIcon aria-hidden />
        <strong>{topic.entity}</strong>
        <span className="sp-topic-metrics">
          {topic.branches.length}{" "}
          {topic.branches.length === 1 ? "query" : "queries"} ·{" "}
          {fmtInt(topic.impressions)} impressions
        </span>
        <span className="sp-topic-priority">Priority {topic.priority}</span>
      </summary>
      <div className="sp-topic-body">
        <div className="sp-pillar">
          <TreeStructureIcon aria-hidden />
          <b>Pillar candidate</b>
          {topic.pillar ? (
            <PageLink url={topic.pillar} />
          ) : (
            <span>Check the ranking URLs first.</span>
          )}
          <ContentBriefButton target={{ topic }} />
        </div>
        <ul>
          {topic.branches.map((row) => (
            <li key={row.query}>
              <div className="sp-node-head">
                <b>{row.attribute}</b>
                <span data-signal={row.status}>{row.status}</span>
              </div>
              <button
                type="button"
                className="sp-node-query"
                onClick={() => onOpen({ dimension: "query", key: row.query })}
              >
                {row.query} <CaretRightIcon aria-hidden />
              </button>
              <div className="sp-node-page">
                <span>
                  {row.key === topic.pillar && topic.pillar
                    ? "Pillar"
                    : "Ranking page"}
                </span>
                {row.key ? <PageLink url={row.key} /> : "URL unavailable"}
                {row.title ? (
                  <span className="sp-topic-title" title={row.title}>
                    {row.title}
                  </span>
                ) : null}
              </div>
              <p>
                {row.action}{" "}
                {row.alternative ? <PageLink url={row.alternative} /> : null}
              </p>
            </li>
          ))}
        </ul>
        {topic.links.size ? (
          <div className="sp-topic-links">
            <b>Check links from the pillar</b>
            {Array.from(topic.links, ([url, anchor]) => (
              <div key={url}>
                “{anchor}” → <PageLink url={url} />
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </details>
  );
}

export function TopicMap({
  property,
  range,
  projectId,
  rows,
  onOpen,
}: {
  projectId: string;
  property: string;
  range: { startDate: string; endDate: string };
  rows: OpportunityRow[];
  onOpen: Open;
}) {
  const [gapsOnly, setGapsOnly] = useState(false);
  const history = useQuery({
    queryKey: ["audit-history", projectId],
    queryFn: () => getAuditHistory({ data: { projectId } }),
  });
  const hosts = new Set(
    rows.map((row) => safeHostname(row.page)).filter(Boolean),
  );
  // History is newest first. Never start a crawl or fetch a URL from GSC.
  const audit = history.data?.find(
    (run) =>
      run.status === AuditStatus.Completed &&
      hosts.has(safeHostname(run.startUrl)),
  );
  const pages = useQuery({
    queryKey: ["topic-map-pages", projectId, audit?.id],
    enabled: !!audit,
    queryFn: () =>
      audit
        ? getAuditPages({
            data: {
              projectId,
              auditId: audit.id,
              page: 1,
              pageSize: AUDIT_ROWS_MAX_PAGE_SIZE,
            },
          })
        : null,
    staleTime: 5 * 60_000,
  });
  const topics = useMemo(
    () => buildTopicMap(rows, pages.data?.rows ?? []),
    [rows, pages.data],
  );
  const gaps = topics.filter((topic) => topic.gaps > 0);
  const branches = topics.flatMap((topic) => topic.branches);
  const count = (status: (typeof branches)[number]["status"]) =>
    branches.filter((row) => row.status === status).length;
  const stats = [
    [topics.length, "Topic group", "Topic groups"],
    [count("Metadata match"), "Metadata match", "Metadata matches"],
    [count("Possible gap"), "Possible gap", "Possible gaps"],
    [count("Other match"), "Other match", "Other matches"],
    [count("Technical check"), "Technical check", "Technical checks"],
    [count("Unverified"), "Unverified query", "Unverified queries"],
  ] as const;
  const visible = gapsOnly && gaps.length ? gaps : topics;
  const date = audit?.startedAt.slice(0, 10) ?? null;
  const pending = history.isPending || (audit && pages.isPending);
  const failed = history.isError || pages.isError;
  return (
    <section className="sp-map" aria-label="Topic map">
      <div className="sp-map-info">
        <div className="sp-map-tools">
          <h3 className="o-sub-title">Topic map</h3>
          {gaps.length ? (
            <label>
              Topics with gaps{" "}
              <Switch checked={gapsOnly} onCheckedChange={setGapsOnly} />
            </label>
          ) : null}
          <SemanticButton
            key={JSON.stringify([projectId, property])}
            disabled={!!pending}
            map={{
              projectId,
              auditId: audit?.id,
              topics: visible,
              property,
              range,
              auditDate: pages.data ? date : null,
              pages: pages.data?.rows ?? [],
              total: pages.data?.totalCount ?? 0,
            }}
          />
          <AddTasksButton
            property={property}
            count={visible.length}
            disabled={!!pending}
            make={() =>
              visible.map(
                (topic) =>
                  buildContentBrief(
                    { range, topics, auditDate: pages.data ? date : null },
                    { topic },
                    /\p{Script=Han}/u.test(topic.entity) ? "zh" : "en",
                  ).task,
              )
            }
          />
          <Btn
            variant="secondary"
            size="sm"
            disabled={!!pending}
            onClick={() => void exportPlan(visible, pages.data ? date : null)}
          >
            <DownloadSimpleIcon aria-hidden />
            Map CSV
          </Btn>
        </div>
        {pending ? (
          <span role="status">
            <Spinner size="xs" /> Checking the latest site audit…
          </span>
        ) : failed ? (
          <div role="alert">
            Couldn’t refresh audit data. Showing available evidence.{" "}
            <Btn
              variant="quiet"
              size="sm"
              onClick={() =>
                void (history.isError ? history.refetch() : pages.refetch())
              }
            >
              Retry
            </Btn>
          </div>
        ) : pages.data ? (
          <p>
            Site audit · {date} · {fmtInt(pages.data.rows.length)} of{" "}
            {fmtInt(pages.data.totalCount)} URLs checked
          </p>
        ) : (
          <p>
            No completed audit for these sites. Page coverage is unverified.
          </p>
        )}
        <div className="sp-map-stats">
          {stats.map(([value, singular, plural]) => (
            <span key={singular}>
              <b>{value}</b> {value === 1 ? singular : plural}
            </span>
          ))}
        </div>
        <details className="sp-map-help">
          <summary>How to read this map</summary>
          <p>
            All counts use the selected GSC opportunities. Groups stay on one
            origin. The pillar favors an indexable audited page, then the URL
            serving the most queries. Priority is the highest query score in the
            group.
          </p>
          <p>
            English and Chinese wording suggests a subject and attribute. The
            audit checks titles and descriptions for these terms. A gap needs a
            page review. Other matches may already answer the question. Check
            suggested links against the live pages before adding them.
          </p>
        </details>
      </div>
      <BriefContext.Provider
        value={{
          topics,
          property,
          range,
          auditDate: pages.data ? date : null,
          pending: !!pending,
        }}
      >
        <CompetitorMap projectId={projectId} rows={rows} />
        {visible.map((topic, i) => (
          <TopicTree
            key={topic.id}
            topic={topic}
            first={i === 0}
            onOpen={onOpen}
          />
        ))}
      </BriefContext.Provider>
    </section>
  );
}
