import { useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  Btn,
  ConfirmAction,
  GlassDialog,
  Seg,
} from "@/client/components/optic";
import { suggestTopicGroups } from "@/serverFunctions/topicGroups";
import { actions } from "@/shared/keyword-opportunities";
import type { Snapshot, Opportunity } from "./scoring";
import { candidatePages, buildPlan } from "./topicPlan";

import { PageBriefDialog, type BriefCache } from "./PageBriefDialog";

type Plan = ReturnType<typeof buildPlan>;
type Cluster = Plan["topics"][number];
type Props = {
  projectId: string;
  snapshot: Snapshot;
  rows: Opportunity[];
  onBack: () => void;
};

function download(plan: Plan, { market, asOf }: Snapshot) {
  const file = { version: 1, market, asOf, ...plan };
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(file, null, 2)], { type: "application/json" }),
  );
  link.download = "topical-map.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
function month(n: number) {
  return new Date(Date.UTC(2020, n - 1)).toLocaleString("en", {
    month: "long",
    timeZone: "UTC",
  });
}

type OpenBrief = { onBrief: (id: number) => void };
function BriefButton({
  page,
  onBrief,
}: OpenBrief & { page: { id: number; keyword: string } }) {
  return (
    <Btn
      size="sm"
      aria-label={"Brief · " + page.keyword}
      onClick={() => onBrief(page.id)}
    >
      Brief
    </Btn>
  );
}

function PageRow({
  onBrief,
  page,
  pillar,
}: OpenBrief & {
  page: Cluster["pillar"];
  pillar: boolean;
}) {
  return (
    <div className="tm-page">
      <div className="tm-role">{pillar ? "Pillar" : "Support"}</div>
      <div>
        <strong>{page.keyword}</strong>
        <p>
          {page.intent === "unknown"
            ? "Intent unclear"
            : page.intent + " · " + page.source}{" "}
          · {actions[page.action]}
          {page.prepare && " · Prepare in " + month(page.prepare)}
        </p>
        <p>{page.url ?? "Proposed page · Check existing coverage"}</p>
        {page.terms.length > 1 && (
          <details>
            <summary>
              {page.terms.length === 2
                ? "1 more query"
                : page.terms.length - 1 + " more queries"}
            </summary>
            {page.terms.slice(1).map((t) => (
              <p key={t.keyword}>
                {t.keyword} · {t.intent}
              </p>
            ))}
          </details>
        )}
      </div>
      <div className="pb-open">
        <b title="Opportunity score">{page.score}</b>
        <BriefButton page={page} onBrief={onBrief} />
      </div>
    </div>
  );
}

function Topic({
  topic,
  first,
  onBrief,
}: OpenBrief & { topic: Cluster; first: boolean }) {
  const { pillar, supports } = topic;
  return (
    <details className="tm-topic" open={first}>
      <summary>
        <strong>{pillar.keyword}</strong> · {1 + supports.length}{" "}
        {supports.length ? "pages" : "page"}
      </summary>
      <PageRow onBrief={onBrief} page={pillar} pillar />
      {supports.map((page) => (
        <PageRow onBrief={onBrief} key={page.id} page={page} pillar={false} />
      ))}
      {supports.length > 0 && (
        <details className="tm-links">
          <summary>{topic.links.length} suggested internal links</summary>
          <p>
            Use the destination phrase as anchor text. Check both pages before
            linking.
          </p>
          {supports.map((page) => (
            <div key={page.id}>
              {pillar.keyword} ↔ {page.keyword}
            </div>
          ))}
        </details>
      )}
    </details>
  );
}

function Calendar({ plan, onBrief }: OpenBrief & { plan: Plan }) {
  if (!plan.calendar.length)
    return (
      <p>
        No writing tasks yet. Monitored pages and queries awaiting evidence stay
        out of the schedule.
      </p>
    );
  return (
    <div>
      {plan.calendar.map((task, i) => (
        <div key={task.id}>
          {task.week !== plan.calendar[i - 1]?.week && (
            <h3>
              Week {task.week} · {task.weekOf}
            </h3>
          )}
          <div className="tm-task">
            <strong>{task.keyword}</strong>
            <span>
              {actions[task.action]}
              {task.prepare && " · Prepare in " + month(task.prepare)}
            </span>
            <BriefButton page={task} onBrief={onBrief} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function TopicMapDialog({ projectId, snapshot, rows, onBack }: Props) {
  const [briefId, setBriefId] = useState<number | null>(null);
  const [cache, setCache] = useState<BriefCache>(new Map());
  const [weekly, setWeekly] = useState(2);
  const [start, setStart] = useState(snapshot.asOf);
  const [view, setView] = useState("topics");
  const [confirm, setConfirm] = useState(false);
  const [useAI, setUseAI] = useState(false);
  const candidates = useMemo(() => candidatePages(rows), [rows]);
  const keywords = candidates.pages.map((p) => p.keyword);
  const ai = useMutation({
    mutationFn: () => suggestTopicGroups({ data: { projectId, keywords } }),
    onSuccess: () => setUseAI(true),
    onSettled: () => setConfirm(false),
    retry: false,
    gcTime: 0,
  });
  const validDate =
    start >= snapshot.asOf && start.length === 10 && start < "9900-01-01";
  const plan = useMemo(
    () =>
      buildPlan(
        candidates,
        validDate ? start : snapshot.asOf,
        weekly,
        useAI ? ai.data : undefined,
      ),
    [candidates, validDate, start, snapshot.asOf, weekly, useAI, ai.data],
  );
  const eligible =
    keywords.length >= 2 &&
    keywords.length <= 50 &&
    keywords.every((k) => k.length <= 256);
  const links = plan.topics.reduce((count, t) => count + t.links.length, 0);
  if (briefId !== null)
    return (
      <PageBriefDialog
        plan={plan}
        id={briefId}
        cache={cache}
        setCache={setCache}
        snapshot={snapshot}
        projectId={projectId}
        onBack={() => setBriefId(null)}
      />
    );
  return (
    <GlassDialog
      title="Topical map"
      description={
        snapshot.market.country +
        " · " +
        snapshot.market.languageCode +
        " · " +
        rows.length +
        " filtered keywords"
      }
      size="wide"
      className="ko-dialog"
      closeButton
      onClose={onBack}
      busy={ai.isPending}
      actions={
        <>
          <Btn onClick={onBack} disabled={ai.isPending}>
            Back to list
          </Btn>
          <Btn
            variant="primary"
            disabled={!validDate || ai.isPending}
            onClick={() => download(plan, snapshot)}
          >
            Export map
          </Btn>
        </>
      }
    >
      <div className="ko-body tm-body">
        <div className="tm-counts">
          {[
            [plan.topics.length, "Topics"],
            [keywords.length, "Pages"],
            [links, "Links"],
            [plan.calendar.length, "Tasks"],
          ].map(([count, label]) => (
            <div key={label}>
              <strong>{count}</strong>
              {label}
            </div>
          ))}
        </div>
        <div className="tm-bar">
          <Seg
            label="Plan view"
            size="sm"
            options={[
              { label: "Topics", value: "topics" },
              { label: "Calendar", value: "calendar" },
            ]}
            value={view}
            onChange={setView}
          />
          {ai.data ? (
            <Seg
              size="sm"
              label="Grouping"
              options={[
                { value: "local", label: "Local" },
                { value: "ai", label: "AI" },
              ]}
              value={useAI ? "ai" : "local"}
              onChange={(v) => setUseAI(v === "ai")}
            />
          ) : (
            eligible && (
              <Btn size="sm" onClick={() => setConfirm(true)}>
                Group with AI
              </Btn>
            )
          )}
        </div>
        {ai.isError && (
          <p role="alert">
            AI grouping failed. The local plan is still available. Check model
            access and usage credits.
          </p>
        )}
        {view === "topics" ? (
          <>
            <p>
              {useAI
                ? "AI grouped related pages by meaning."
                : "Local groups use shared wording and ranking URLs."}{" "}
              Existing pages take priority as pillars.{" "}
              {eligible || ai.data
                ? ""
                : "Filter to 2–50 pages with terms up to 256 characters for AI grouping."}
            </p>
            {plan.topics.map((topic, i) => (
              <Topic
                onBrief={setBriefId}
                key={plan.method + topic.pillar.id}
                topic={topic}
                first={i === 0}
              />
            ))}
          </>
        ) : (
          <>
            <div className="tm-settings">
              <label>
                First week starts
                <input
                  className="o-input"
                  type="date"
                  value={start}
                  min={snapshot.asOf}
                  onChange={(e) => setStart(e.target.value)}
                />
              </label>
              <label>
                Tasks per week
                <select
                  className="o-input"
                  value={weekly}
                  onChange={(e) => setWeekly(Number(e.target.value))}
                >
                  {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
            </div>
            <p>
              Seasonal topics come first, then higher scores. Review each pillar
              before its supporting pages. Dates are suggestions only.
            </p>
            {validDate ? (
              <Calendar onBrief={setBriefId} plan={plan} />
            ) : (
              <p role="alert">
                Choose a start date on or after {snapshot.asOf}.
              </p>
            )}
          </>
        )}
        {plan.held.length > 0 && (
          <details className="tm-hold">
            <summary>Needs verification · {plan.held.length}</summary>
            <p>
              Check demand or validate the ranking URL before assigning a page.
            </p>
            {plan.held.map((term) => (
              <div key={term}>{term}</div>
            ))}
          </details>
        )}
        <p>
          Export before going back. Returning to the list discards this plan.
        </p>
      </div>
      {confirm && (
        <ConfirmAction
          title="Group pages with AI?"
          tone="default"
          confirmLabel="Run paid grouping"
          onConfirm={() => ai.mutate()}
          onClose={() => setConfirm(false)}
          pending={ai.isPending}
        >
          Send {keywords.length} page keywords and your project market to the
          configured model. Usage charges may apply. URLs, scores and raw files
          stay out of the request.
        </ConfirmAction>
      )}
    </GlassDialog>
  );
}
