import { useReadOnly } from "@/client/features/team/readOnly";
import { createContext, useContext, useState, type ReactNode } from "react";
import { ListChecksIcon, DownloadSimpleIcon } from "@phosphor-icons/react";
import { toast } from "sonner";
import { Btn, GlassDialog, Seg } from "@/client/components/optic";
import { downloadFile } from "@/client/lib/download";

import {
  canAssign,
  type enqueue,
  handoff,
} from "@/shared/editorial/agentTasks";
import { TaskEditor } from "./TaskEditor";

import { useEditorialQueue, type Queue } from "./useEditorialQueue";
import { QueueSettings } from "./QueueSettings";

const QueueContext = createContext<Queue | null>(null);

export function AgentQueueProvider({
  projectId,
  owner,
  property,
  children,
}: {
  projectId: string;
  owner?: string;
  property?: string;
  children: ReactNode;
}) {
  if (useReadOnly() || !owner || !property) return children;
  return (
    <ConnectedQueue
      key={JSON.stringify([owner, projectId, property])}
      scope={{ owner, projectId, property }}
    >
      {children}
    </ConnectedQueue>
  );
}

function ConnectedQueue({
  scope,
  children,
}: {
  scope: Parameters<typeof useEditorialQueue>[0];
  children: ReactNode;
}) {
  const [opened, setOpened] = useState(false);
  const queue = useEditorialQueue(scope, () => setOpened(true));
  return (
    <QueueContext.Provider value={queue}>
      {children}
      {opened && <QueueDialog queue={queue} onClose={() => setOpened(false)} />}
    </QueueContext.Provider>
  );
}

export function QueueButton() {
  const queue = useContext(QueueContext);
  return queue ? (
    <Btn size="sm" onClick={queue.show}>
      <ListChecksIcon aria-hidden />
      Agent queue · {queue.tasks.length}
    </Btn>
  ) : null;
}

export function AddTasksButton({
  property,
  count,
  make,
  disabled,
  onAdded,
}: {
  property: string;
  count?: number;
  make: () => Parameters<typeof enqueue>[1];
  disabled?: boolean;
  onAdded?: () => void;
}) {
  const queue = useContext(QueueContext);
  if (!queue || queue.property !== property) return null;
  async function add() {
    if (!queue) return;
    const result = await queue.save({ type: "add", items: make() });
    if (result) {
      const added = result.length - queue.tasks.length;
      if (added)
        toast.success(
          added === 1 ? "One task queued" : added + " tasks queued",
        );
      else toast.info("No new tasks. Existing assignments were kept.");
      onAdded?.();
      queue.show();
    }
  }
  return (
    <Btn
      size="sm"
      disabled={disabled || !queue.available || queue.pending}
      title="Save briefs for review"
      onClick={() => void add()}
    >
      <ListChecksIcon aria-hidden />
      {count === undefined
        ? "Queue"
        : "Queue " + count + (count === 1 ? " topic" : " topics")}
    </Btn>
  );
}

type StageFilter = "all" | "work" | "review" | "approved" | "live";

function QueueDialog({
  queue,
  onClose,
}: {
  queue: Queue;
  onClose: () => void;
}) {
  const { tasks } = queue;
  const [filter, setFilter] = useState<StageFilter>("all");
  const [selected, setSelected] = useState<string[]>([]);
  const [open, setOpen] = useState<string>();
  const [format, setFormat] = useState<"md" | "json">("json");
  const visible = tasks.filter((task) => {
    if (filter === "work") return canAssign(task);
    if (filter === "review") return task.status === "In review";
    if (filter === "approved") return task.status === "Approved";
    if (filter === "live") return task.status === "Published";
    return true;
  });
  const available = visible.filter(canAssign);
  const picked = available.filter((task) => selected.includes(task.id));
  const all = available.length > 0 && picked.length === available.length;
  async function load(file: File) {
    if (file.size > 4000000) {
      toast.error("Choose a JSON file under 4 MB.");
      return;
    }
    try {
      const content = await file.text();
      if (await queue.save({ type: "drafts", text: content })) {
        setSelected([]);
        setOpen(undefined);
        setFilter("review");
        toast.success("Drafts ready to review");
      }
    } catch {
      toast.error("Could not read the draft file.");
    }
  }
  return (
    <GlassDialog
      size="wide"
      className="sp-agent-dialog"
      title="Agent queue"
      description={
        queue.localMode
          ? "Saved in this browser. Sync to move these tasks and drafts to your account."
          : "Saved to your account for this project and Search Console property. Only you can approve drafts."
      }
      onClose={onClose}
      closeButton
      actions={
        <>
          <Seg<"json" | "md">
            size="sm"
            label="Handoff format"
            options={[
              { value: "json", label: "JSON" },
              { value: "md", label: "Markdown" },
            ]}
            value={format}
            onChange={setFormat}
          />
          <Btn
            variant={picked.length ? "primary" : "secondary"}
            size="sm"
            disabled={!picked.length}
            onClick={() =>
              downloadFile(
                handoff(picked, format),
                "writer-tasks." + format,
                format === "json" ? "application/json" : "text/markdown",
              )
            }
          >
            <DownloadSimpleIcon aria-hidden />
            Export {picked.length}
          </Btn>
        </>
      }
    >
      <QueueSettings queue={queue} />
      <div className="sp-task-tools">
        <Seg<StageFilter>
          size="sm"
          label="Task stage"
          options={[
            { value: "all", label: "All " + tasks.length },
            { value: "work", label: "To write" },
            { value: "review", label: "Review" },
            { value: "approved", label: "Approved" },
            { value: "live", label: "Published" },
          ]}
          value={filter}
          onChange={(value) => {
            setFilter(value);
            setSelected([]);
            setOpen(undefined);
          }}
        />
        <label className="sp-import-label">
          Import drafts
          <input
            type="file"
            disabled={queue.pending || !queue.available}
            aria-label="Import drafts"
            accept="application/json,.json"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void load(file);
            }}
          />
        </label>
      </div>
      {available.length > 0 && (
        <label className="sp-task-all">
          <input
            type="checkbox"
            checked={all}
            onChange={() =>
              setSelected(all ? [] : available.map((row) => row.id))
            }
          />{" "}
          Select all ready for writing ({available.length})
        </label>
      )}
      <div className="sp-task-list">
        {!queue.available ? (
          <p role="alert">
            {queue.loading
              ? "Loading queue…"
              : "Could not open the queue. Check the Search Console connection and reload."}
          </p>
        ) : !visible.length ? (
          <p>
            {tasks.length
              ? "No tasks at this stage."
              : "Open Opportunities → Topic map to queue topics or choose a saved language and keyword in Content brief."}
          </p>
        ) : null}
        {visible.map((task) => (
          <div className="sp-task" key={task.id}>
            <div className="sp-task-row">
              <input
                type="checkbox"
                aria-label={"Select " + task.primary}
                disabled={!canAssign(task)}
                checked={canAssign(task) && selected.includes(task.id)}
                onChange={(e) =>
                  setSelected(
                    e.target.checked
                      ? [...selected, task.id]
                      : selected.filter((id) => id !== task.id),
                  )
                }
              />
              <button
                type="button"
                aria-expanded={open === task.id}
                onClick={() => setOpen(open === task.id ? undefined : task.id)}
              >
                <span>
                  <b>{task.primary}</b>
                  <small>
                    {task.host} · {task.language.toUpperCase()} · {task.kind}
                  </small>
                </span>
                <span>
                  {task.priority === null
                    ? "Research"
                    : "Priority " + task.priority}
                </span>
                <span data-stage={task.status}>{task.status}</span>
              </button>
            </div>
            {open === task.id && (
              <TaskEditor
                key={task.status + task.revision}
                task={task}
                queue={queue}
              />
            )}
          </div>
        ))}
      </div>
    </GlassDialog>
  );
}
