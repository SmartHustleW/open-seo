import { lazy, Suspense, useState } from "react";
import { useReadOnly } from "@/client/features/team/readOnly";
import { AdsPlanner } from "./AdsPlanner";
const EmdashDialog = lazy(() => import("../emdash/EmdashDialog"));
const OpportunityDialog = lazy(() =>
  import("../opportunities/OpportunityDialog").then((module) => ({
    default: module.OpportunityDialog,
  })),
);
const TrendsDialog = lazy(() =>
  import("../trends/TrendsDialog").then((module) => ({
    default: module.TrendsDialog,
  })),
);

const dialogs = {
  Emdash: EmdashDialog,
  Trends: TrendsDialog,
  Opportunities: OpportunityDialog,
};
export function ResearchActions({ projectId }: { projectId: string }) {
  const [dialog, setDialog] = useState<keyof typeof dialogs | null>(null);
  if (useReadOnly()) return null;
  const Dialog = dialog ? dialogs[dialog] : null;
  return (
    <>
      <div className="ko-actions">
        <button
          type="button"
          className="o-btn o-btn-secondary o-sm"
          onClick={() => setDialog("Opportunities")}
        >
          Opportunities
        </button>
        <button
          type="button"
          className="o-btn o-btn-secondary o-sm"
          aria-label="Google Trends"
          onClick={() => setDialog("Trends")}
        >
          <span>
            <span className="ko-provider">Google </span>Trends
          </span>
        </button>
        <button
          type="button"
          className="o-btn o-btn-secondary o-sm"
          onClick={() => setDialog("Emdash")}
        >
          EmDash
        </button>
        <AdsPlanner projectId={projectId} />
      </div>
      {Dialog && (
        <Suspense fallback={null}>
          <Dialog
            key={projectId}
            projectId={projectId}
            onClose={() => setDialog(null)}
          />
        </Suspense>
      )}
    </>
  );
}
