import { AppError } from "@/server/lib/errors";
import { GscService } from "@/server/features/gsc/services/GscService";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";
import { applyEdit, type Edit } from "@/shared/editorial/commands";
import {
  canAssign,
  handoff,
  type AgentTask,
} from "@/shared/editorial/agentTasks";
import {
  EditorialRepository as repository,
  type Scope,
  type Snapshot,
} from "./EditorialRepository";

async function load(scope: Scope) {
  const connection = await GscService.getConnection(scope.projectId);
  if (!connection || connection.siteUrl !== scope.property)
    throw new AppError("FORBIDDEN");
  return repository.read(scope);
}

async function view(scope: Scope) {
  const { queue, tasks } = await load(scope);
  return {
    tasks,
    version: queue?.version ?? 0,
    writer: !!queue?.writer,
    daily: !!queue?.nextScan,
    lastFailure: queue?.lastFailure ?? null,
    scheduling: (await getOptionalEnvValue("AUTH_MODE")) === "password",
    report: queue ? await repository.latestScan(queue.id) : null,
  };
}

export function checkCapacity(tasks: AgentTask[]) {
  if (
    tasks.length > 250 ||
    new TextEncoder().encode(JSON.stringify(tasks)).length > 8000000
  )
    throw new AppError(
      "VALIDATION_ERROR",
      "Archive finished work before adding more tasks.",
    );
}

async function edit(scope: Scope, version: number, command: Edit) {
  const before = await load(scope);
  if (version !== (before.queue?.version ?? 0)) throw new AppError("CONFLICT");
  if (
    command.type === "daily" &&
    command.enabled &&
    (await getOptionalEnvValue("AUTH_MODE")) !== "password"
  )
    throw new AppError("FORBIDDEN");
  let tasks: AgentTask[];
  try {
    tasks = applyEdit(before.tasks, command, scope.property);
  } catch {
    throw new AppError("VALIDATION_ERROR");
  }
  checkCapacity(tasks);
  const settings =
    command.type === "writer"
      ? { writer: Number(command.enabled) }
      : command.type === "daily"
        ? {
            nextScan: command.enabled ? new Date().toISOString() : null,
            lastFailure: null,
          }
        : {};
  await repository.save(scope, before, {
    tasks,
    action: command.type,
    settings,
  });
  return view(scope);
}

async function history(scope: Scope, id: string) {
  const { queue } = await load(scope);
  return queue ? repository.history(queue.id, id) : [];
}

async function writerQueue(scope: Scope): Promise<Snapshot> {
  const before = await load(scope);
  if (!before.queue?.writer)
    throw new AppError("FORBIDDEN", "Enable MCP writer access in Agent queue.");
  return before;
}

async function assignments(scope: Scope, limit: number) {
  const { tasks } = await writerQueue(scope);
  const ready = tasks.filter(canAssign);
  return {
    available: ready.length,
    markdown: ready.length
      ? handoff(ready.slice(0, limit), "mcp")
      : "No pending assignments.",
  };
}

async function submit(
  scope: Scope,
  id: string,
  revision: number,
  draft: string,
) {
  const before = await writerQueue(scope);
  const task = before.tasks.find((row) => row.id === id);
  if (!task || !canAssign(task) || task.revision !== revision)
    throw new AppError("CONFLICT");
  const tasks = applyEdit(
    before.tasks,
    { type: "drafts", text: JSON.stringify([{ id, revision, draft }]) },
    scope.property,
  );
  checkCapacity(tasks);
  await repository.save(scope, before, { tasks, action: "writer-draft" });
  return { id, revision: revision + 1, status: "In review" };
}

export const EditorialService = { view, edit, history, assignments, submit };
