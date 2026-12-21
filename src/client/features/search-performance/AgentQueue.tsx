import {
  createContext,
  useContext,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { ListChecksIcon, DownloadSimpleIcon } from "@phosphor-icons/react";
import { toast } from "sonner";
import { Btn, GlassDialog, Seg } from "@/client/components/optic";
import { downloadFile } from "@/client/lib/download";

import {
  canAssign,
  enqueue,
  handoff,
  parseQueue,
  receiveDrafts,
  type AgentTask,
} from "./agentTasks";
import { TaskEditor } from "./TaskEditor";

type Scope = { projectId: string; property: string };
type Save = (change: (tasks: AgentTask[]) => AgentTask[]) => boolean;
export type Queue = Scope & {
  tasks: AgentTask[];
  save: Save;
  show: () => void;
  available: boolean;
};
const QueueContext = createContext<Queue | null>(null);

function subscribe(notify: () => void) {
  window.addEventListener("storage", notify);
  window.addEventListener("openseo-queue-change", notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener("openseo-queue-change", notify);
  };
}

function read(key: string) {
  try {
    return localStorage.getItem(key) ?? "[]";
  } catch {
    return null;
  }
}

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
  const key = JSON.stringify([
    "openseo-agent-queue-v1",
    owner,
    projectId,
    property,
  ]);
  const [opened, setOpened] = useState<string>();
  const raw = useSyncExternalStore(
    subscribe,
    () => (owner && property ? read(key) : null),
    () => null,
  );
  const tasks = useMemo(() => {
    try {
      return raw !== null ? parseQueue(raw) : null;
    } catch {
      return null;
    }
  }, [raw]);
  const save: Save = (change) => {
    if (!tasks || read(key) !== raw) {
      toast.error("Queue unavailable or changed. Reload before saving.");
      return false;
    }
    let next: AgentTask[];
    try {
      next = change(tasks);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Check the task details.",
      );
      return false;
    }
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      toast.error("Browser storage is full or unavailable. No changes saved.");
      return false;
    }
    window.dispatchEvent(new Event("openseo-queue-change"));
    return true;
  };
  const queue =
    owner && property
      ? {
          projectId,
          property,
          tasks: tasks ?? [],
          save,
          show: () => setOpened(key),
          available: !!tasks,
        }
      : null;
  return (
    <QueueContext.Provider value={queue}>
      {children}
      {queue && opened === key && (
        <QueueDialog queue={queue} onClose={() => setOpened(undefined)} />
      )}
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
  function add() {
    if (!queue) return;
    let added = 0;
    if (
      queue.save((current) => {
        const next = enqueue(current, make());
        added = next.length - current.length;
        return next;
      })
    ) {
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
      disabled={disabled || !queue.available}
      title="Save briefs in this browser for review"
      onClick={add}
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
      if (queue.save((current) => receiveDrafts(current, content))) {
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
      description="Saved in this browser only. Export assignments to a writer and import drafts for human review."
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
            Queue storage is unavailable or unreadable. Check browser storage
            and reload.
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
