import { useMemo, useState } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { MagnifyingGlassMinusIcon, TargetIcon } from "@phosphor-icons/react";
import {
  DataGrid,
  fmtInt,
  Pager,
  Seg,
  type GridSort,
} from "@/client/components/optic";
import type { getSearchPerformanceOpportunities } from "@/serverFunctions/searchPerformance";
import {
  isDefaultOpportunityPositionRange,
  SEARCH_PERFORMANCE_PAGE_SIZES,
  type OpportunityPositionRange,
} from "@/types/schemas/search-performance";
import {
  formatPositionBand,
  formatPositionBandProse,
} from "./PositionRangeControl";
import {
  opportunityColumns,
  type OpportunityRow,
} from "./SearchPerformanceColumns";
import { TopicMap } from "./TopicMap";
import type { DetailSelection } from "./searchPerformanceQueries";
import {
  ErrorStrip,
  Footer,
  LoadingTable,
  Message,
  nextSort,
  sortRows,
} from "./tableParts";

export type OpportunitiesQuery = UseQueryResult<
  Awaited<ReturnType<typeof getSearchPerformanceOpportunities>>
>;

function opportunityValue(row: OpportunityRow, field: string) {
  if (field === "priority") return row.priority;
  if (field === "ctr") return row.ctr;
  if (field === "clicks") return row.clicks;
  if (field === "position") return row.position;
  return row.impressions;
}

/** Queries whose best-ranking page sits in the chosen position band, ready to
 *  save or track. */
export function Opportunities({
  projectId,
  query,
  positionRange,
  onResetPositionRange,
  page,
  pageSize,
  onPage,
  onPageSize,
  filtered,
  onClearFilters,
  selected,
  onSelectedChange,
  current,
  onOpen,
}: {
  projectId: string;
  query: OpportunitiesQuery;
  positionRange: OpportunityPositionRange;
  onResetPositionRange: () => void;
  page: number;
  pageSize: number;
  onPage: (page: number) => void;
  onPageSize: (size: number) => void;
  filtered: boolean;
  onClearFilters: () => void;
  selected: Set<string>;
  onSelectedChange: (next: Set<string>) => void;
  current: DetailSelection | null;
  onOpen: (selection: DetailSelection) => void;
}) {
  const [sort, setSort] = useState<GridSort>({
    field: "priority",
    dir: "desc",
  });
  const [view, setView] = useState<"list" | "topic" | "map">("list");
  const columns = useMemo(() => opportunityColumns(view === "topic"), [view]);
  const data = query.data?.connected ? query.data : null;
  const rows = useMemo(() => data?.rows ?? [], [data]);
  const hasMore = data?.hasMore ?? false;
  const sorted = useMemo(() => {
    const ordered = sortRows(rows, sort, opportunityValue);
    if (view !== "topic") return ordered;
    // Keep the selected sort within topics and rank topics by their first row.
    const topics = new Map<string, OpportunityRow[]>();
    for (const row of ordered) {
      const group = topics.get(row.topic);
      if (group) group.push(row);
      else topics.set(row.topic, [row]);
    }
    return Array.from(topics.values()).flat();
  }, [rows, sort, view]);
  const customRange = !isDefaultOpportunityPositionRange(positionRange);
  const rangeLabel = formatPositionBand(positionRange);

  const error = query.isError ? (
    <ErrorStrip
      error={query.error}
      retrying={query.isFetching}
      onRetry={() => void query.refetch()}
    />
  ) : null;

  if (query.isPending) {
    return <LoadingTable tab="striking" showPosition />;
  }
  if (query.data && !query.data.connected) return null;
  if (!data) return <div className="sp-error-only">{error}</div>;

  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const start = (page - 1) * pageSize;
  const pageRows = sorted.slice(start, start + pageSize);

  if (rows.length === 0) {
    return (
      <>
        {error}
        {filtered ? (
          <Message
            icon={MagnifyingGlassMinusIcon}
            title="No opportunities match these filters"
            actions={
              <>
                <button
                  type="button"
                  className="o-btn o-btn-secondary o-sm"
                  onClick={onClearFilters}
                >
                  Clear filters
                </button>
                {customRange ? (
                  <button
                    type="button"
                    className="o-btn o-btn-quiet o-sm"
                    onClick={onResetPositionRange}
                  >
                    Reset position to 5–20
                  </button>
                ) : null}
              </>
            }
          />
        ) : customRange ? (
          <Message
            icon={MagnifyingGlassMinusIcon}
            title={`No opportunities in positions ${rangeLabel}`}
            actions={
              <button
                type="button"
                className="o-btn o-btn-secondary o-sm"
                onClick={onResetPositionRange}
              >
                Reset to 5–20
              </button>
            }
          />
        ) : (
          <Message icon={TargetIcon} title="No opportunities in these dates">
            Opportunities are queries whose best page ranks 5 to 20, where a
            better page could reach the top results. They appear here once
            Search Console reports some.
          </Message>
        )}
      </>
    );
  }
  if (pageRows.length === 0) {
    return (
      <>
        {error}
        <Message
          icon={MagnifyingGlassMinusIcon}
          title="This page is past the end"
          actions={
            <button
              type="button"
              className="o-btn o-btn-secondary o-sm"
              onClick={() => onPage(1)}
            >
              Go to the first page
            </button>
          }
        />
      </>
    );
  }

  const topicCount = new Set(rows.map((row) => row.topic)).size;
  const overlapCount = rows.filter((row) => row.overlap).length;
  const totalLabel = hasMore
    ? `top ${fmtInt(rows.length)}`
    : fmtInt(rows.length);

  return (
    <>
      {error}
      <div className="sp-tab-note sp-research-head">
        <div>
          <h3 className="o-sub-title">
            Keyword research{hasMore ? " · Top 100 by impressions" : ""}
          </h3>
          <p>
            Best page ranks {formatPositionBandProse(positionRange)} ·{" "}
            {topicCount} {topicCount === 1 ? "topic" : "topics"} ·{" "}
            {rows.filter((row) => row.lowCtr).length} low CTR · {overlapCount}{" "}
            {overlapCount === 1 ? "page overlap" : "page overlaps"}
          </p>
        </div>
        <Seg<"list" | "topic" | "map">
          label="Keyword grouping"
          value={view}
          options={[
            { value: "list", label: "List" },
            { value: "topic", label: "By topic" },
            { value: "map", label: "Topic map" },
          ]}
          onChange={(next) => {
            setView(next);
            onPage(1);
          }}
        />
      </div>
      {view === "map" ? (
        <TopicMap
          property={data.property}
          projectId={projectId}
          range={data.range}
          rows={rows}
          onOpen={onOpen}
        />
      ) : (
        <>
          <div className="sp-research-grid">
            <DataGrid
              label="Opportunities"
              columns={columns}
              rows={pageRows}
              getRowId={(row) => row.query}
              sort={sort}
              onSort={(field) => {
                setSort((currentSort) => nextSort(currentSort, field));
                onPage(1);
              }}
              selection={{ selected, onChange: onSelectedChange }}
              currentRowId={current?.dimension === "query" ? current.key : null}
              onRowOpen={(row) =>
                onOpen({ dimension: "query", key: row.query })
              }
            />
          </div>
          <Footer
            range={
              pageCount > 1
                ? `${fmtInt(start + 1)}–${fmtInt(start + pageRows.length)} of ${totalLabel} opportunities`
                : hasMore
                  ? `Top ${fmtInt(rows.length)} opportunities`
                  : `${fmtInt(rows.length)} ${rows.length === 1 ? "opportunity" : "opportunities"}`
            }
            pageSize={pageSize}
            onPageSize={onPageSize}
            showSizes={rows.length > SEARCH_PERFORMANCE_PAGE_SIZES[0]}
            pager={<Pager page={page} pageCount={pageCount} onPage={onPage} />}
            busy={query.isFetching && !query.isPending}
          />
        </>
      )}
    </>
  );
}
