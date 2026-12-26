import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Btn, GlassDialog, Seg } from "@/client/components/optic";
import { Textarea } from "@/client/components/ui/textarea";
import {
  adsPlannerAvailable,
  runAdsPlan,
} from "@/serverFunctions/googleAdsPlanner";
import { getKeywordSuggestions } from "@/serverFunctions/keywords";
import { plannerLanguages, type AdsPlan } from "@/shared/google-ads-planner";
import {
  LOCATION_OPTIONS,
  DEFAULT_LOCATION_CODE,
} from "@/shared/keyword-locations";

const problems = {
  busy: "A plan is running or just finished. Wait 15 seconds before trying again.",
  quota:
    "Google Ads refused the request due to a quota limit. Check your quota before retrying.",
  invalid:
    "Google Ads rejected these terms or market settings. Check the inputs.",
  unavailable: "Google Ads could not return the plan. Try again later.",
  authorization:
    "Check the Google Ads grant, developer token and client account permissions.",
  disabled: "Planning is unavailable for this project.",
};

type Plan = Extract<Awaited<ReturnType<typeof runAdsPlan>>, { ok: true }>;

function download(plan: Plan, request: AdsPlan) {
  const { mode, locationCode, languageId } = request;
  const blob = new Blob(
    [JSON.stringify({ mode, locationCode, languageId, ...plan }, null, 2)],
    { type: "application/json" },
  );
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "google-ads-plan.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function Results({ plan }: { plan: Plan }) {
  if (!plan.rows.length)
    return (
      <p role="status">
        Google Ads returned no matching terms. Try broader keywords or a
        different market.
      </p>
    );
  const number = new Intl.NumberFormat("en", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  });
  return (
    <div className="grid gap-3 text-[13px]">
      <p className="text-(--o-ink-2)">
        {plan.rows.length} results · {plan.currency} · Average monthly searches
        are estimates. Close variants may share volume.{" "}
        {plan.hasMore ? "Only the first page is shown." : ""}
      </p>
      <p className="text-(--o-ink-2)">
        Change compares the latest three months with the previous three. Bids
        reflect the 20th and 80th percentiles for top-of-page ads. Expand a
        keyword for monthly estimates.
      </p>
      {plan.rows.map((row, index) => (
        <details key={index} className="border-b border-(--o-slab-edge) pb-3">
          <summary className="cursor-pointer break-words">
            <strong>{row.keyword}</strong>
            <span className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <span>
                Avg. searches
                <br />
                <b>{row.averageMonthlySearches?.toLocaleString("en") ?? "—"}</b>
              </span>
              <span>
                3-month change
                <br />
                <b>
                  {row.changePercent == null ? "—" : row.changePercent + "%"}
                </b>
              </span>
              <span>
                Ad competition
                <br />
                <b>
                  {[row.adCompetition, row.adCompetitionIndex]
                    .filter((value) => value != null)
                    .join(" · ") || "—"}
                </b>
              </span>
              <span>
                Bid range
                <br />
                <b>
                  {row.bidLow == null && row.bidHigh == null
                    ? "—"
                    : [row.bidLow, row.bidHigh]
                        .map((value) =>
                          value == null ? "—" : number.format(value),
                        )
                        .join(" – ")}
                </b>
              </span>
            </span>
          </summary>
          <p className="mt-2 text-(--o-ink-2)">
            Monthly searches {row.monthly.length === 0 && "unavailable"}
          </p>
          <ul className="mt-1 grid grid-cols-2 gap-1 sm:grid-cols-4">
            {row.monthly.map((item) => (
              <li key={item.date}>
                {item.date} · {item.volume?.toLocaleString("en") ?? "—"}
              </li>
            ))}
          </ul>
          {row.closeVariants.length > 0 && (
            <p className="mt-2 break-words">
              Close variants · {row.closeVariants.join(", ")}
            </p>
          )}
        </details>
      ))}
    </div>
  );
}

export function AdsPlanner({ projectId }: { projectId: string }) {
  const [open, setOpen] = useState(false);
  const available = useQuery({
    queryKey: ["ads-planner", projectId],
    queryFn: () => adsPlannerAvailable({ data: { projectId } }),
    retry: false,
    staleTime: 60000,
  });
  if (!available.data) return null;
  return (
    <>
      <Btn
        aria-label="Google Ads planner"
        size="sm"
        onClick={() => setOpen(true)}
      >
        <span>
          <span className="ko-provider">Google </span>Ads planner
        </span>
      </Btn>
      {open && (
        <PlannerDialog projectId={projectId} onClose={() => setOpen(false)} />
      )}
    </>
  );
}

function PlannerDialog({
  projectId,
  onClose,
}: {
  projectId: string;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<AdsPlan["mode"]>("ideas");
  const [locationCode, setLocation] = useState(DEFAULT_LOCATION_CODE);
  const [languageId, setLanguage] = useState(1000);
  const [text, setText] = useState("");
  const terms = [
    ...new Set(
      text
        .split(/\r?\n/)
        .map((value) => value.trim())
        .filter(Boolean),
    ),
  ];
  const limit = mode === "ideas" ? 20 : 100;
  const tooLong = terms.some((term) => term.length > 80);
  const local = useMutation({
    mutationFn: () =>
      getKeywordSuggestions({
        data: { projectId, sources: ["saved", "topics"] },
      }),
    onSuccess: (result) =>
      setText(result.suggestions.map((s) => s.keyword).join("\n")),
    retry: false,
    gcTime: 0,
  });
  const plan = useMutation({
    mutationFn: (data: AdsPlan) => runAdsPlan({ data }),
    retry: false,
    gcTime: 0,
  });
  const result = plan.data?.ok ? plan.data : null;
  const request = {
    projectId,
    mode,
    locationCode,
    languageId,
    keywords: terms,
  };
  const country = LOCATION_OPTIONS.find(
    (item) => item.code === locationCode,
  )?.label;
  const language = plannerLanguages.find(([, , id]) => id === languageId)?.[1];
  const busy = local.isPending || plan.isPending;
  return (
    <GlassDialog
      title="Google Ads planner"
      onClose={onClose}
      closeButton
      busy={busy}
      size={result ? "wide" : "lg"}
      className="ads-plan"
      description={
        result
          ? `${country} · ${language} · Google Search`
          : "Plan a Search campaign using your Google Ads account. This tool cannot publish ads."
      }
      actions={
        result ? (
          <>
            <Btn onClick={() => plan.reset()}>Edit inputs</Btn>
            <Btn variant="primary" onClick={() => download(result, request)}>
              Download JSON
            </Btn>
          </>
        ) : (
          <Btn
            variant="primary"
            pending={plan.isPending}
            disabled={
              busy || terms.length === 0 || terms.length > limit || tooLong
            }
            onClick={() => plan.mutate(request)}
          >
            Get estimates
          </Btn>
        )
      }
      note={!result ? "Up to 2 Google Ads API operations" : undefined}
    >
      {result ? (
        <Results plan={result} />
      ) : (
        <fieldset disabled={busy} className="grid min-w-0 gap-4 text-[13px]">
          <Seg<AdsPlan["mode"]>
            block
            label="Plan type"
            value={mode}
            onChange={setMode}
            options={[
              { value: "ideas", label: "Keyword ideas" },
              { value: "history", label: "Historical metrics" },
            ]}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid min-w-0 gap-2">
              Country
              <select
                className="w-full rounded-lg border border-(--o-slab-edge) bg-(--o-raised) p-2"
                value={locationCode}
                onChange={(e) => setLocation(Number(e.target.value))}
              >
                {LOCATION_OPTIONS.map((item) => (
                  <option key={item.code} value={item.code}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid min-w-0 gap-2">
              Language
              <select
                className="w-full rounded-lg border border-(--o-slab-edge) bg-(--o-raised) p-2"
                value={languageId}
                onChange={(e) => setLanguage(Number(e.target.value))}
              >
                {plannerLanguages.map(([, label, id]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="grid gap-2">
            Keywords · {terms.length} of {limit}
            <Textarea
              className="max-h-40 min-h-24"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="One keyword per line"
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <Btn
              size="sm"
              disabled={busy || !!text.trim()}
              pending={local.isPending}
              onClick={() => local.mutate()}
            >
              Use project seeds
            </Btn>
            <span className="text-(--o-ink-2)">
              Review terms before sending them to Google.
            </span>
          </div>
          {local.isError ? (
            <p role="alert">Could not read project keywords.</p>
          ) : local.data?.suggestions.length === 0 && !text ? (
            <p role="status">No short saved keywords or topics found.</p>
          ) : null}
          {tooLong || terms.length > limit ? (
            <p role="alert">Use up to {limit} terms of 80 characters each.</p>
          ) : null}
          {plan.isError || plan.data?.ok === false ? (
            <p role="alert">
              {plan.data?.ok === false
                ? problems[plan.data.reason]
                : problems.unavailable}
            </p>
          ) : null}
        </fieldset>
      )}
    </GlassDialog>
  );
}
