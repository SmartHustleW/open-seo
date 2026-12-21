import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CaretRightIcon, DownloadSimpleIcon } from "@phosphor-icons/react";
import { Btn, fmtInt, Switch } from "@/client/components/optic";
import { projectsQueryOptions } from "@/client/features/projects/projectQueries";
import { exportRows } from "@/client/lib/exportRows";
import { getDomainKeywordsPage } from "@/serverFunctions/domain";
import { LOCATIONS, resolveLabsMarket } from "@/shared/keyword-locations";
import { parseResearchTarget } from "@/shared/researchScope";
import { safeHostname } from "@/shared/safe-url";
import { PageLink, type OpportunityRow } from "./SearchPerformanceColumns";
import { compareDomains } from "@/shared/editorial/compareDomains";
import { ContentBriefButton } from "./ContentBrief";
import { CompetitorEvidence } from "./CompetitorEvidence";

type Market = { projectId: string; locationCode: number; languageCode: string };
type Topics = ReturnType<typeof compareDomains>["topics"];

async function loadSamples(market: Market, host: string, competitor: string) {
  const fetchSample = (domain: string) =>
    getDomainKeywordsPage({
      data: {
        ...market,
        domain,
        scope: "domain",
        page: 1,
        pageSize: 200,
        sortMode: "traffic",
        sortOrder: "desc",
        filters: {},
      },
    });
  const own = await fetchSample(host);
  const rival = await fetchSample(competitor);
  return { own, rival };
}

type Samples = Awaited<ReturnType<typeof loadSamples>>;

function download(topics: Topics, { own, rival }: Samples, market: Market) {
  return exportRows({
    feature: "search_performance",
    format: "csv",
    filename: "competitor-topics",
    headers: [
      "Own domain",
      "Competitor",
      "Location code",
      "Language",
      "Own fetched",
      "Competitor fetched",
      "Topic",
      "On GSC map",
      "Keyword",
      "Signal",
      "Own position",
      "Competitor position",
      "Volume",
      "KD",
      "Own URL",
      "Competitor URL",
      "GSC page",
    ],
    rows: topics.flatMap((topic) =>
      topic.items.map((item) => [
        own.domain,
        rival.domain,
        market.locationCode,
        market.languageCode,
        own.fetchedAt,
        rival.fetchedAt,
        topic.name,
        topic.mapped,
        item.keyword,
        item.status,
        item.ownRank,
        item.rivalRank,
        item.volume,
        item.difficulty,
        item.ownUrl,
        item.rivalUrl,
        item.gscUrl,
      ]),
    ),
  });
}

function Comparison({
  samples,
  rows,
  market,
}: {
  samples: Samples;
  rows: OpportunityRow[];
  market: Market;
}) {
  const { own, rival } = samples;
  const plan = useMemo(
    () => compareDomains(own, rival, rows),
    [own, rival, rows],
  );
  const [onlyReview, setOnlyReview] = useState(false);
  const [limit, setLimit] = useState(10);
  const review = plan.topics.filter((topic) => topic.review > 0);
  const visible = onlyReview && review.length ? review : plan.topics;
  return (
    <div className="sp-compare-results">
      <div className="sp-compare-info">
        <div className="sp-compare-line">
          <strong>Competitor topics</strong>
          {review.length > 0 && (
            <label>
              Topics to review{" "}
              <Switch checked={onlyReview} onCheckedChange={setOnlyReview} />
            </label>
          )}
          <Btn
            size="sm"
            disabled={!visible.length}
            onClick={() => void download(visible, samples, market)}
          >
            <DownloadSimpleIcon aria-hidden />
            Comparison CSV
          </Btn>
        </div>
        <p>
          {own.domain} · {own.keywords.length} rows ·{" "}
          {own.fetchedAt.slice(0, 10)} &nbsp; / &nbsp; {rival.domain} ·{" "}
          {rival.keywords.length} rows · {rival.fetchedAt.slice(0, 10)}
        </p>
        <div className="sp-map-stats">
          <span>
            <b>{plan.topics.length}</b>{" "}
            {plan.topics.length === 1 ? "Topic" : "Topics"}
          </span>
          <span>
            <b>{plan.shared}</b>{" "}
            {plan.shared === 1 ? "Shared keyword" : "Shared keywords"}
          </span>
          <span>
            <b>{plan.behind}</b> Behind
          </span>
          <span>
            <b>{plan.check}</b> Check coverage
          </span>
        </div>
        {!plan.hasBaseline && (
          <p role="status">
            No ranked keywords in your sample. Coverage cannot be assessed.
          </p>
        )}
        {!rival.keywords.length && (
          <p role="status">
            No competitor keywords returned. Try another domain.
          </p>
        )}
        <details className="sp-map-help">
          <summary>How to compare samples</summary>
          <p>
            Counts use distinct ranked keywords per host. Behind means both
            domains rank and the competitor has a better position. Check
            coverage means the keyword is absent from your sample and the
            selected GSC opportunities. Check the full Queries report before
            planning a new page.
          </p>
          <p>
            GSC filters affect topic matches and coverage checks. A new topic is
            outside the selected map. KD is the provider’s keyword difficulty
            estimate. A dash means unavailable. The CSV includes all groups
            matching this comparison filter.
          </p>
        </details>
      </div>
      {visible.slice(0, limit).map((topic, i) => (
        <details
          className="sp-topic sp-compare-topic"
          key={topic.name}
          open={i === 0}
        >
          <summary>
            <CaretRightIcon aria-hidden />
            <strong>{topic.name}</strong>
            <span className="sp-topic-metrics">
              {topic.mapped ? "On GSC map" : "New topic"} · You {topic.own} ·
              Competitor {topic.rival}
            </span>
            <span className="sp-topic-priority">{topic.review} to review</span>
          </summary>
          <div className="sp-compare-items">
            <ContentBriefButton
              target={{
                comparison: {
                  topic,
                  own: own.domain,
                  rival: rival.domain,
                  ownDate: own.fetchedAt.slice(0, 10),
                  rivalDate: rival.fetchedAt.slice(0, 10),
                  market:
                    (LOCATIONS[market.locationCode] ?? market.locationCode) +
                    " · " +
                    market.languageCode,
                },
              }}
            />
            {topic.items.map((item) => (
              <div className="sp-compare-item" key={item.keyword}>
                <div className="sp-compare-line">
                  <b>{item.keyword}</b>
                  <span data-review={item.review}>{item.status}</span>
                </div>
                <p>
                  You {item.ownRank ? "#" + item.ownRank : "—"} · Competitor{" "}
                  {item.rivalRank ? "#" + item.rivalRank : "—"} · Volume{" "}
                  {item.volume === null ? "—" : fmtInt(item.volume)} · KD{" "}
                  {item.difficulty ?? "—"}
                </p>
                <div className="sp-compare-line">
                  {item.ownUrl && (
                    <span>
                      You <PageLink url={item.ownUrl} />
                    </span>
                  )}
                  {item.rivalUrl && (
                    <span>
                      Competitor <PageLink url={item.rivalUrl} />
                    </span>
                  )}
                  {item.gscUrl && (
                    <span>
                      GSC <PageLink url={item.gscUrl} />
                    </span>
                  )}
                </div>
                <CompetitorEvidence
                  market={market}
                  keyword={item.keyword}
                  own={own.domain}
                  rival={rival.domain}
                  hasUrl={!!item.rivalUrl}
                />
              </div>
            ))}
          </div>
        </details>
      ))}
      {visible.length > limit && (
        <Btn size="sm" onClick={() => setLimit(limit + 10)}>
          Show more topics
        </Btn>
      )}
    </div>
  );
}

function CompareForm({
  market,
  host,
  rows,
}: {
  market: Market;
  host: string;
  rows: OpportunityRow[];
}) {
  const [input, setInput] = useState("");
  const [error, setError] = useState("");
  const comparison = useMutation({
    retry: false,
    mutationFn: (competitor: string) => loadSamples(market, host, competitor),
  });
  function submit() {
    if (comparison.isPending) return;
    const parsed = parseResearchTarget(input, "domain");
    if (!parsed.ok) return setError(parsed.message);
    if (parsed.target.hostname === host)
      return setError("Choose a different domain.");
    setError("");
    setInput(parsed.target.hostname);
    comparison.mutate(parsed.target.hostname);
  }
  return (
    <>
      <form
        className="sp-compare-form"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <div className="sp-compare-line">
          <b>{host}</b>
          <span>vs</span>
          <span className="o-field">
            <input
              aria-label="Competitor domain"
              disabled={comparison.isPending}
              value={input}
              maxLength={253}
              placeholder="competitor.com"
              onChange={(event) => {
                setInput(event.target.value);
                setError("");
              }}
            />
          </span>
          <Btn
            size="sm"
            type="submit"
            variant="primary"
            pending={comparison.isPending}
            disabled={!input.trim()}
          >
            Compare
          </Btn>
        </div>
        <p>
          {LOCATIONS[market.locationCode] ?? market.locationCode} ·{" "}
          {market.languageCode.toUpperCase()} · Up to 200 organic keywords per
          domain by traffic. Two DataForSEO lookups. Charges may apply.
        </p>
        {error && <p role="alert">{error}</p>}
        {comparison.isError && (
          <p role="alert">
            Couldn’t load both samples. Check DataForSEO access and credits
            before retrying.
          </p>
        )}
      </form>
      {comparison.data && (
        <Comparison rows={rows} samples={comparison.data} market={market} />
      )}
    </>
  );
}

export function CompetitorMap({
  projectId,
  rows,
}: {
  projectId: string;
  rows: OpportunityRow[];
}) {
  const projects = useQuery(projectsQueryOptions());
  const project = projects.data?.find((item) => item.id === projectId);
  const hosts = Array.from(
    new Set(
      rows.flatMap((row) => {
        const host = safeHostname(row.page);
        return host ? [host] : [];
      }),
    ),
  );
  const [selected, setSelected] = useState("");
  const host = hosts.includes(selected) ? selected : hosts[0];
  const market = project
    ? { projectId, ...resolveLabsMarket({}, project) }
    : null;
  return (
    <details className="sp-domain-comparison">
      <summary>Compare domains</summary>
      {hosts.length > 1 && (
        <label>
          GSC site{" "}
          <select
            value={host}
            onChange={(event) => setSelected(event.target.value)}
          >
            {hosts.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
      )}
      {host && market ? (
        <CompareForm
          key={JSON.stringify([host, market])}
          host={host}
          market={market}
          rows={rows}
        />
      ) : (
        <p>
          {projects.isPending
            ? "Loading project…"
            : "A project and a valid GSC page are required."}
        </p>
      )}
    </details>
  );
}
