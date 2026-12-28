import { AgentDialog } from "./AgentDialog";
import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Btn, ConfirmAction, GlassDialog } from "@/client/components/optic";
import { loadEmdashReport, getEmdashAdvice } from "@/serverFunctions/emdash";
import {
  ReportViews,
  type Report,
  type Page,
  type Advice,
} from "./ReportViews";

type Props = { projectId: string; onClose: () => void };

function download(report: Report, reviews: Map<string, Advice>) {
  const file = {
    version: 1,
    ...report,
    reviews: [...reviews].map(([id, advice]) => ({ id, ...advice })),
  };
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(file, null, 2)], { type: "application/json" }),
  );
  link.download = "emdash-" + report.today + ".json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function Reader({
  projectId,
  onClose,
  report,
  sync,
}: Props & { report: Report; sync: () => void }) {
  const [selected, select] = useState<Page | null>(null);
  const [reviews, setReviews] = useState(new Map<string, Advice>());
  const ai = useMutation({
    mutationFn: ({ title, headings, queries, reasons }: Page) =>
      getEmdashAdvice({
        data: {
          projectId,
          title,
          headings,
          queries: queries.map((q) => q.query),
          reasons,
        },
      }),
    retry: false,
    onSuccess: (result, page) =>
      setReviews((prev) => new Map(prev).set(page.id, result)),
    onSettled: () => select(null),
  });
  const [again, setAgain] = useState(false);
  const [agent, showAgent] = useState(false);
  if (agent)
    return (
      <AgentDialog projectId={projectId} onBack={() => showAgent(false)} />
    );
  return (
    <GlassDialog
      title="EmDash content"
      description={report.collection + " · Published pages · " + report.today}
      size="wide"
      className="ko-dialog"
      closeButton
      onClose={onClose}
      busy={ai.isPending}
      actions={
        <>
          <Btn
            disabled={ai.isPending}
            onClick={() => (reviews.size ? setAgain(true) : sync())}
          >
            Sync again
          </Btn>
          <Btn
            variant="primary"
            disabled={ai.isPending}
            onClick={() => download(report, reviews)}
          >
            Export report
          </Btn>
        </>
      }
    >
      <div className="ko-body tm-body">
        <div className="tm-bar">
          <strong>Live report</strong>
          <Btn size="sm" onClick={() => showAgent(true)}>
            Daily agent
          </Btn>
        </div>
        {ai.isError && (
          <p role="alert">
            Review failed. Check model access and credits before trying again.
          </p>
        )}
        <ReportViews
          report={report}
          reviews={reviews}
          onReview={(page) => {
            ai.reset();
            select(page);
          }}
        />
        {reviews.size > 0 && (
          <p>Export to keep AI reviews before closing or syncing again.</p>
        )}
      </div>
      {selected && (
        <ConfirmAction
          title="Review this page with AI?"
          tone="default"
          confirmLabel="Run paid review"
          onConfirm={() => ai.mutate(selected)}
          onClose={() => select(null)}
          pending={ai.isPending}
        >
          Send the title “{selected.title}”, up to six headings, five query
          phrases, priority reasons and the project market to the configured
          model. Usage charges may apply. The article body stays on the server.
          No changes will be published.
        </ConfirmAction>
      )}
      {again && (
        <ConfirmAction
          title="Replace this report?"
          tone="default"
          confirmLabel="Replace report"
          onConfirm={sync}
          onClose={() => setAgain(false)}
        >
          Syncing clears your current AI reviews. Export the report first to
          keep them.
        </ConfirmAction>
      )}
    </GlassDialog>
  );
}

const errors = {
  disabled:
    "Requires password sign-in, integration management access and an EmDash connection for this project. Configure a read token on the server.",
  denied:
    "EmDash denied access. Check the token and the content:read permission.",
  unavailable:
    "EmDash could not be read. Check the CMS address, collection and response format.",
};
export default function EmdashDialog(props: Props) {
  const { projectId, onClose } = props;
  const [agent, showAgent] = useState(false);
  const request = useQuery({
    queryKey: ["emdash-index", projectId],
    queryFn: () => loadEmdashReport({ data: { projectId } }),
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    gcTime: 0,
    staleTime: Infinity,
  });
  const sync = () => void request.refetch();
  const data = request.data;
  if (agent)
    return (
      <AgentDialog projectId={projectId} onBack={() => showAgent(false)} />
    );
  if (!request.isFetching && !request.isError && data?.status === "ready")
    return (
      <Reader
        {...props}
        key={request.dataUpdatedAt}
        report={data}
        sync={sync}
      />
    );
  return (
    <GlassDialog
      title="EmDash content"
      closeButton
      onClose={onClose}
      actions={
        <Btn disabled={request.isFetching} onClick={sync}>
          Try again
        </Btn>
      }
    >
      <div className="ko-body">
        {request.isFetching ? (
          <p role="status">
            Reading published pages and comparing Search Console data…
          </p>
        ) : (
          <>
            {" "}
            <Btn onClick={() => showAgent(true)}>Daily agent</Btn>
            <p role="alert">
              {data && data.status !== "ready"
                ? errors[data.status]
                : errors.unavailable}
            </p>
          </>
        )}
      </div>
    </GlassDialog>
  );
}
