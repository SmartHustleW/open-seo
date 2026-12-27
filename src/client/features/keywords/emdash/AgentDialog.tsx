import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
  Btn,
  ConfirmAction,
  GlassDialog,
  fmtInt,
} from "@/client/components/optic";
import {
  loadEmdashAgent,
  toggleEmdashAgent,
} from "@/serverFunctions/emdashAgent";
import { inferIntent } from "@/shared/queryTopics";
import { safeHttpUrl } from "@/shared/safe-url";
import { ArticleEditor } from "../opportunities/ArticleEditor";

type Status = Awaited<ReturnType<typeof loadEmdashAgent>>;
type Daily = NonNullable<Status["daily"]>;
type Brief = Daily["briefs"][number];
type Props = { projectId: string; onBack: () => void };

function save({ daily, weekly, failedAt, weekFailed }: Status) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob(
      [
        JSON.stringify(
          { version: 1, daily, weekly, failedAt, weekFailed },
          null,
          2,
        ),
      ],
      { type: "application/json" },
    ),
  );
  link.download = "emdash-agent-" + daily?.date + ".json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
function Weekly({ week: w }: { week: NonNullable<Status["weekly"]> }) {
  return (
    <section className="em-card">
      <strong>
        Weekly report · {w.range.startDate} – {w.range.endDate}
      </strong>
      <p>
        Compared with {w.previousRange.startDate} – {w.previousRange.endDate} ·{" "}
        {w.matched} of {w.indexed} pages matched in both weeks
        {w.truncated ? " · Limited sample" : ""}
      </p>
      {w.recent && w.prior ? (
        <div className="em-metrics">
          <div>
            Clicks
            <strong>
              {fmtInt(w.prior.clicks)} → {fmtInt(w.recent.clicks)}
            </strong>
          </div>
          <div>
            Impressions
            <strong>
              {fmtInt(w.prior.impressions)} → {fmtInt(w.recent.impressions)}
            </strong>
          </div>
          <div>
            Declining pages<strong>{w.declining}</strong>
          </div>
        </div>
      ) : (
        <p>No comparable pages in this sample.</p>
      )}
      {w.losses.map((l) => (
        <div className="tm-bar" key={l.url}>
          <a
            href={safeHttpUrl(l.url) ?? undefined}
            target="_blank"
            rel="noreferrer"
          >
            {l.title}
          </a>
          <strong>
            {l.prior} → {l.recent} clicks
          </strong>
        </div>
      ))}
    </section>
  );
}
function Update({ brief: b, edit }: { brief: Brief; edit: () => void }) {
  return (
    <section className="em-card">
      <div className="tm-bar">
        <strong>{b.draft.h1}</strong>
        <b>Priority {b.priority}</b>
      </div>
      {b.url && (
        <a
          href={safeHttpUrl(b.url) ?? undefined}
          target="_blank"
          rel="noreferrer"
        >
          {b.url}
        </a>
      )}
      <p>
        {b.prior &&
          b.recent &&
          "Clicks " +
            fmtInt(b.prior.clicks) +
            " → " +
            fmtInt(b.recent.clicks) +
            " · "}
        {b.reasons.join(" · ")}
        {b.pending && " · Pending revision"}
        {b.partial && " · Partial text"}
      </p>
      <p>{b.draft.goal}</p>
      <details>
        <summary>Outline and checks</summary>
        {b.draft.outline.map((o, i) => (
          <div className="ko-detail" key={i}>
            <strong>{o.heading}</strong>
            <p>{o.detail}</p>
            <p>{o.proof}</p>
          </div>
        ))}
        {b.draft.tasks.slice(1).map((task, i) => (
          <p key={i}>{task}</p>
        ))}
        {b.links.map((l) => (
          <p key={l.target}>
            <a
              href={safeHttpUrl(l.target) ?? undefined}
              target="_blank"
              rel="noreferrer"
            >
              {l.anchor}
            </a>
          </p>
        ))}
      </details>
      <div className="tm-bar">
        <p>
          {b.language === "zh" ? "中文" : "English"} · {b.keyword}
        </p>
        <Btn size="sm" onClick={edit}>
          Open editor
        </Btn>
      </div>
    </section>
  );
}
function Briefs({ daily, edit }: { daily: Daily; edit: (b: Brief) => void }) {
  return (
    <>
      <div className="tm-counts">
        <div>
          <strong>{daily.pages}</strong>Published pages
        </div>
        <div>
          <strong>{daily.queued}</strong>Review queue
        </div>
        <div>
          <strong>{daily.gsc === "ready" ? daily.declining : "—"}</strong>Clicks
          down ≥20%
        </div>
        <div>
          <strong>{daily.gsc === "ready" ? daily.overlaps : "—"}</strong>Shared
          queries
        </div>
      </div>
      <strong>Update briefs · {daily.date}</strong>
      <p>
        {daily.gsc === "ready"
          ? "28-day comparison · " +
            daily.previousRange.startDate +
            " – " +
            daily.previousRange.endDate +
            " → " +
            daily.range.startDate +
            " – " +
            daily.range.endDate
          : "Search Console · " + daily.gsc}
        {daily.incomplete && " · Incomplete sample"}
      </p>
      {daily.briefs.length ? (
        <p>
          Up to ten priorities. Verify each outline against the live article.
          Delivery creates a separate draft and leaves the original unchanged.
        </p>
      ) : (
        <p>No pages flagged in this sample.</p>
      )}
      {daily.briefs.map((b) => (
        <Update key={b.id} brief={b} edit={() => edit(b)} />
      ))}
    </>
  );
}
export function AgentDialog({ projectId, onBack }: Props) {
  const [confirm, setConfirm] = useState(false);
  const [selected, edit] = useState<Brief | null>(null);
  const [sessions, setSessions] = useState(new Map<string, string>());
  const request = useQuery({
    queryKey: ["emdash-agent", projectId],
    queryFn: () => loadEmdashAgent({ data: { projectId } }),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const toggle = useMutation({
    mutationFn: (enabled: boolean) =>
      toggleEmdashAgent({ data: { projectId, enabled } }),
    retry: false,
    onSuccess: async () => {
      setSessions(new Map());
      await request.refetch();
    },
    onSettled: () => setConfirm(false),
  });
  const data = request.isError ? undefined : request.data;
  const busy = request.isFetching || toggle.isPending;
  if (selected && data) {
    const { keyword, url, priority, links, related, draft, language } =
      selected;
    return (
      <ArticleEditor
        projectId={projectId}
        snapshot={data}
        draft={draft}
        language={language}
        ctx={{
          keyword,
          url,
          links,
          related,
          role: "support",
          score: priority,
          action: "refresh",
          week: null,
          intent: inferIntent(keyword.toLowerCase()),
          intentSource: "wording",
        }}
        session={sessions.get(selected.id)}
        onBack={(text) => {
          setSessions((old) => new Map(old).set(selected.id, text));
          edit(null);
        }}
      />
    );
  }
  return (
    <GlassDialog
      title="EmDash daily agent"
      size="wide"
      className="ko-dialog"
      closeButton
      onClose={onBack}
      busy={toggle.isPending}
      description="Read-only sync · No scheduled AI charges or publishing"
      actions={
        <>
          <Btn disabled={busy} onClick={onBack}>
            Back
          </Btn>
          <Btn disabled={busy} onClick={() => void request.refetch()}>
            Refresh
          </Btn>
          <Btn
            variant="primary"
            disabled={busy || !data?.daily}
            onClick={() => data && save(data)}
          >
            Export digest
          </Btn>
        </>
      }
    >
      <div className="ko-body tm-body">
        {request.isFetching && <p role="status">Checking schedule…</p>}
        {request.isError && (
          <p role="alert">
            Check integration access and the EmDash server configuration.
          </p>
        )}
        {toggle.isError && (
          <p role="alert">
            Could not confirm this change. Refresh to check the schedule.
          </p>
        )}
        {data && (
          <>
            <section className="ko-source">
              <div>
                <strong>
                  {data.changed
                    ? "Configuration changed"
                    : data.enabled
                      ? "Daily sync enabled"
                      : "Daily sync off"}
                </strong>
                <p>
                  {data.property ?? "No Search Console property"} · Pacific time
                </p>
              </div>
              <Btn size="sm" disabled={busy} onClick={() => setConfirm(true)}>
                {data.enabled ? "Stop sync" : "Enable daily sync"}
              </Btn>
            </section>
            {data.changed ? (
              <p role="alert">
                Stop and re-enable to use the current CMS, market and Search
                Console settings.
              </p>
            ) : !data.enabled ? (
              <p>
                Read published posts daily, generate up to ten update briefs and
                compare completed weeks. Reports are available here to project
                integration administrators.
              </p>
            ) : (
              <>
                {data.failedAt && (
                  <p role="alert">
                    Sync failed at {data.failedAt}. Check access and
                    connections. The scheduler retries after one hour.
                  </p>
                )}
                {data.weekFailed && (
                  <p role="alert">
                    Weekly update failed. Check the date of any previous report
                    below.
                  </p>
                )}
                {data.weekly && <Weekly week={data.weekly} />}
                {data.daily ? (
                  <Briefs daily={data.daily} edit={edit} />
                ) : (
                  <p>
                    Waiting for the scheduler. Refresh after the next
                    five-minute tick.
                  </p>
                )}
              </>
            )}
          </>
        )}
      </div>
      {confirm && data && (
        <ConfirmAction
          title={
            data.enabled ? "Stop the daily agent?" : "Start the daily agent?"
          }
          tone="default"
          confirmLabel={data.enabled ? "Stop and clear" : "Enable schedule"}
          pending={toggle.isPending}
          onConfirm={() => toggle.mutate(!data.enabled)}
          onClose={() => setConfirm(false)}
        >
          {data.enabled
            ? "This stops the project schedule and clears its saved digest. Export it first if needed."
            : "The project will read published EmDash articles and available Search Console data every day. The latest results are kept in project storage. Only an editor can approve and send a draft."}
        </ConfirmAction>
      )}
    </GlassDialog>
  );
}
