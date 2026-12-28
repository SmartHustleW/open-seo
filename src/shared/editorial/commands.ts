import { z } from "zod";
import { belongsToProperty } from "../publication";
import {
  enqueue,
  identity,
  receiveDrafts,
  reviewTask,
  taskSchema,
  type AgentTask,
} from "./agentTasks";

const assignment = taskSchema
  .pick({
    host: true,
    primary: true,
    language: true,
    brief: true,
    kind: true,
    priority: true,
    suggestedPage: true,
  })
  .extend({ host: taskSchema.shape.host.nullable() });

export const editSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("add"),
    items: z.array(assignment).min(1).max(100),
  }),
  z.object({ type: z.literal("drafts"), text: z.string().max(4000000) }),
  z.object({ type: z.literal("remove"), id: z.uuid() }),
  z.object({
    type: z.literal("review"),
    id: z.uuid(),
    action: z.discriminatedUnion("type", [
      z.object({ type: z.literal("approve") }),
      z.object({
        type: z.literal("changes"),
        feedback: z.string().trim().min(1).max(4000),
      }),
      z.object({
        type: z.literal("publish"),
        page: z.string().max(4096),
        date: z.iso.date(),
      }),
      z.object({ type: z.literal("correct") }),
    ]),
  }),
  z.object({ type: z.literal("migrate"), tasks: z.array(taskSchema).max(250) }),
  z.object({ type: z.literal("writer"), enabled: z.boolean() }),
  z.object({ type: z.literal("daily"), enabled: z.boolean() }),
]);
export type Edit = z.infer<typeof editSchema>;

function mergeLocal(
  tasks: AgentTask[],
  incoming: AgentTask[],
  property: string,
) {
  const ids = new Set(tasks.map((t) => t.id));
  const keys = new Set(tasks.map(identity));
  for (const task of incoming) {
    if (ids.has(task.id) || keys.has(identity(task)))
      throw new Error(
        "A local task already exists on the server. No tasks were imported.",
      );
    ids.add(task.id);
    keys.add(identity(task));
    const published = task.status === "Published";
    const drafted = task.status !== "Queued";
    if (
      drafted !== !!task.draft ||
      drafted !== task.revision > 0 ||
      (task.status === "Changes requested" && !task.feedback?.trim()) ||
      published !== !!task.publication ||
      (task.publication && !belongsToProperty(task.publication.page, property))
    ) {
      throw new Error("Check the local draft and publication records.");
    }
  }
  return enqueue([...tasks, ...incoming], []);
}

export function applyEdit(tasks: AgentTask[], edit: Edit, property: string) {
  switch (edit.type) {
    case "add":
      return enqueue(tasks, edit.items);
    case "drafts":
      return receiveDrafts(tasks, edit.text);
    case "review":
      if (!tasks.some((t) => t.id === edit.id))
        throw new Error("Unknown task.");
      return tasks.map((t) =>
        t.id === edit.id ? reviewTask(t, edit.action, property) : t,
      );
    case "remove":
      return tasks.filter((t) => t.id !== edit.id);
    case "migrate":
      return mergeLocal(tasks, edit.tasks, property);
    default:
      return tasks;
  }
}
