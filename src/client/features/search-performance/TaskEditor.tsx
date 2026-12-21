import { useState } from "react";
import { Btn } from "@/client/components/optic";
import { downloadFile } from "@/client/lib/download";
import { publicationDay } from "@/shared/publication";
import {
  canAssign,
  receiveDrafts,
  reviewTask,
  type AgentTask,
} from "./agentTasks";
import type { Queue } from "./AgentQueue";
import { PublicationImpact } from "./PublicationImpact";

export function TaskEditor({ task, queue }: { task: AgentTask; queue: Queue }) {
  const [text, setText] = useState("");
  const [page, setPage] = useState(task.suggestedPage ?? "");
  const [date, setDate] = useState("");
  const [confirm, setConfirm] = useState(false);
  function transition(action: Parameters<typeof reviewTask>[1]) {
    queue.save((tasks) =>
      tasks.map((row) =>
        row.id === task.id ? reviewTask(row, action, queue.property) : row,
      ),
    );
  }
  return (
    <div className="sp-task-editor">
      <details>
        <summary>Saved brief</summary>
        <pre>{task.brief}</pre>
      </details>
      {task.feedback && <p>Reviewer feedback · {task.feedback}</p>}
      {task.draft && (
        <div className="sp-task-draft">
          <b>
            {task.status === "Changes requested" ? "Previous draft" : "Draft"} ·{" "}
            {task.revision}
          </b>
          <pre>{task.draft}</pre>
        </div>
      )}
      {canAssign(task) && (
        <div className="sp-task-form">
          <label>
            Writer draft
            <textarea
              placeholder="Paste the draft here or import the agent’s JSON file"
              maxLength={100000}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          <div>
            <Btn
              size="sm"
              variant="secondary"
              disabled={!text.trim()}
              onClick={() =>
                queue.save((tasks) =>
                  receiveDrafts(
                    tasks,
                    JSON.stringify([
                      { id: task.id, revision: task.revision, draft: text },
                    ]),
                  ),
                )
              }
            >
              Submit for review
            </Btn>
          </div>
        </div>
      )}
      {task.status === "In review" && (
        <div className="sp-task-form">
          <label>
            Revision notes
            <textarea
              maxLength={4000}
              value={text}
              placeholder="Required when requesting changes"
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          <div className="sp-task-tools">
            <Btn
              size="sm"
              disabled={!text.trim()}
              onClick={() => transition({ type: "changes", feedback: text })}
            >
              Request changes
            </Btn>
            <Btn
              size="sm"
              variant="secondary"
              onClick={() => transition({ type: "approve" })}
            >
              Approve draft
            </Btn>
          </div>
        </div>
      )}
      {task.status === "Approved" && (
        <div className="sp-task-form">
          <p>
            Record a page already published in your CMS. This only saves the URL
            and date.
          </p>
          <label>
            Published URL
            <input
              type="url"
              value={page}
              maxLength={4096}
              onChange={(e) => setPage(e.target.value)}
            />
          </label>
          <label>
            Publication date (Pacific time)
            <input
              type="date"
              value={date}
              max={publicationDay()}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
          <div>
            <Btn
              size="sm"
              variant="secondary"
              disabled={!date || !page}
              onClick={() => transition({ type: "publish", page, date })}
            >
              Record publication
            </Btn>
          </div>
        </div>
      )}
      {task.status === "Published" && task.publication && (
        <>
          <PublicationImpact
            projectId={queue.projectId}
            property={queue.property}
            {...task.publication}
          />
          <div>
            <Btn size="sm" onClick={() => transition({ type: "correct" })}>
              Reset publication record
            </Btn>
          </div>
        </>
      )}
      <div className="sp-task-tools">
        {task.draft && (
          <Btn
            size="sm"
            onClick={() =>
              downloadFile(
                task.draft ?? "",
                "draft-" + task.id + ".md",
                "text/markdown",
              )
            }
          >
            Download draft
          </Btn>
        )}
        {confirm ? (
          <>
            <span>Remove this task and its draft?</span>
            <Btn size="sm" onClick={() => setConfirm(false)}>
              Cancel
            </Btn>
            <Btn
              size="sm"
              variant="danger"
              onClick={() =>
                queue.save((tasks) => tasks.filter((row) => row.id !== task.id))
              }
            >
              Remove task
            </Btn>
          </>
        ) : (
          <Btn size="sm" variant="quiet" onClick={() => setConfirm(true)}>
            Remove
          </Btn>
        )}
      </div>
    </div>
  );
}
