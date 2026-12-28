import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Btn } from "@/client/components/optic";
import { downloadFile } from "@/client/lib/download";
import { getEditorialHistory } from "@/serverFunctions/editorial";
import type { Queue } from "./useEditorialQueue";

export function QueueSettings({ queue }: { queue: Queue }) {
  const { server, local, pending } = queue;
  const report = server?.report;
  if (!server) return null;
  return (
    <div className="sp-sync">
      {!!local?.length && (
        <div className="sp-task-tools">
          <span>{local.length} local tasks in this browser</span>
          <Btn
            size="sm"
            disabled={pending}
            onClick={() => void queue.migrate()}
          >
            Sync local tasks
          </Btn>
          <Btn
            size="sm"
            variant="quiet"
            onClick={() =>
              downloadFile(
                JSON.stringify(local, null, 2),
                "local-tasks.json",
                "application/json",
              )
            }
          >
            Save backup
          </Btn>
        </div>
      )}
      {!local && (
        <p role="alert">
          This browser’s local queue could not be read. Its data has been left
          in place.
        </p>
      )}
      {!queue.localMode && (
        <div className="sp-task-tools">
          <label>
            <input
              type="checkbox"
              checked={server.writer}
              disabled={pending}
              onChange={(e) =>
                void queue.save({ type: "writer", enabled: e.target.checked })
              }
            />{" "}
            MCP writer access
          </label>
          {server.scheduling && (
            <label>
              <input
                type="checkbox"
                checked={server.daily}
                disabled={pending}
                onChange={(e) =>
                  void queue.save({ type: "daily", enabled: e.target.checked })
                }
              />{" "}
              Daily GSC scan
            </label>
          )}
          <Btn
            size="sm"
            variant="quiet"
            disabled={pending}
            onClick={() => void queue.refresh()}
          >
            Refresh
          </Btn>
        </div>
      )}
      {server.writer && (
        <p>
          Authorized MCP clients can read pending briefs and submit drafts for
          review.
        </p>
      )}
      {server.daily && !report && (
        <p>
          Waiting for the next scheduled run. Up to five new topics per day.
        </p>
      )}
      {server.lastFailure && (
        <p role="alert">
          Last scan failed. Check project access, Search Console and queue
          capacity. The scheduler will retry.
        </p>
      )}
      {report && (
        <details>
          <summary>
            Weekly report · {report.startDate} – {report.endDate}
          </summary>
          <p>
            {report.clicks ?? "—"} clicks · {report.impressions ?? "—"}{" "}
            impressions · {report.reportedDays}/7 days reported
          </p>
          <p>
            Previous week · {report.priorClicks ?? "—"} clicks ·{" "}
            {report.priorDays}/7 days reported
          </p>
          <p>
            Latest scan · {report.added} new tasks from 28 days of Web search
            data
          </p>
        </details>
      )}
    </div>
  );
}

export function DraftHistory({ queue, id }: { queue: Queue; id: string }) {
  const [open, setOpen] = useState(false);
  const { owner, projectId, property } = queue;
  const history = useQuery({
    queryKey: [
      "editorial-history",
      owner,
      projectId,
      property,
      id,
      queue.server?.version,
    ],
    enabled: open,
    retry: false,
    queryFn: () =>
      getEditorialHistory({ data: { owner, projectId, property, id } }),
  });
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Draft history</summary>
      {history.isError ? (
        <p>Could not load revisions.</p>
      ) : history.isPending ? (
        <p>Loading…</p>
      ) : (
        history.data.map((row) => (
          <details key={row.revision}>
            <summary>
              Revision {row.revision} · {row.createdAt.slice(0, 10)}
            </summary>
            <pre>{row.draft}</pre>
          </details>
        ))
      )}
    </details>
  );
}
