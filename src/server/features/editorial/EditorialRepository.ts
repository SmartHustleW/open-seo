import { sort } from "remeda";
import { and, asc, desc, eq, isNull, lte } from "drizzle-orm";
import { db } from "@/db";
import { runBatch, type BatchStatement } from "@/db/runBatch";
import { isUniqueViolation } from "@/db/isUniqueViolation";
import {
  editorialQueues as queues,
  editorialChanges,
  editorialTasks as tasks,
  editorialDrafts as drafts,
  editorialScans as scans,
  projects,
  member,
  gscConnections,
} from "@/db/schema";
import { AppError } from "@/server/lib/errors";
import { taskSchema, type AgentTask } from "@/shared/editorial/agentTasks";

export type Scope = { projectId: string; userId: string; property: string };
export type Scan = Omit<typeof scans.$inferInsert, "queueId">;
type Queue = typeof queues.$inferSelect;
export type Snapshot = { queue: Queue | null; tasks: AgentTask[] };

async function read(scope: Scope): Promise<Snapshot> {
  const [queue] = await db
    .select()
    .from(queues)
    .where(
      and(
        eq(queues.userId, scope.userId),
        eq(queues.projectId, scope.projectId),
        eq(queues.property, scope.property),
      ),
    )
    .limit(1);
  if (!queue) return { queue: null, tasks: [] };
  const rows = await db
    .select({ task: tasks, draft: drafts.draft })
    .from(tasks)
    .leftJoin(
      drafts,
      and(eq(drafts.taskId, tasks.id), eq(drafts.revision, tasks.revision)),
    )
    .where(eq(tasks.queueId, queue.id))
    .orderBy(asc(tasks.createdAt), asc(tasks.id));
  const items = rows.map(({ task, draft }) =>
    taskSchema.parse({
      ...task,
      draft: draft ?? undefined,
      feedback: task.feedback ?? undefined,
      publication: task.page
        ? { page: task.page, date: task.publishedOn }
        : undefined,
    }),
  );
  return {
    queue,
    tasks: sort(items, (a, b) => (b.priority ?? -1) - (a.priority ?? -1)),
  };
}

async function history(queueId: string, taskId: string) {
  return db
    .select({
      revision: drafts.revision,
      draft: drafts.draft,
      createdAt: drafts.createdAt,
    })
    .from(drafts)
    .innerJoin(tasks, eq(drafts.taskId, tasks.id))
    .where(and(eq(tasks.queueId, queueId), eq(tasks.id, taskId)))
    .orderBy(desc(drafts.revision))
    .limit(25);
}

async function latestScan(queueId: string) {
  const [row] = await db
    .select()
    .from(scans)
    .where(eq(scans.queueId, queueId))
    .orderBy(desc(scans.endDate))
    .limit(1);
  return row ?? null;
}

type Change = {
  action: string;
  tasks: AgentTask[];
  settings?: Partial<Pick<Queue, "nextScan" | "writer" | "lastFailure">>;
  scan?: Scan;
};

async function save(scope: Scope, before: Snapshot, change: Change) {
  const queueId = before.queue?.id ?? crypto.randomUUID();
  const version = (before.queue?.version ?? 0) + 1;
  const createdAt = new Date().toISOString();
  const previous = new Map(before.tasks.map((t) => [t.id, t]));
  try {
    await runBatch((tx) => {
      // A competing batch consumes the same unique version. A failed insert
      // rolls back every task, revision and setting in this batch.
      const writes: BatchStatement[] = [];
      if (!before.queue)
        writes.push(
          tx.insert(queues).values({
            id: queueId,
            projectId: scope.projectId,
            userId: scope.userId,
            property: scope.property,
            version,
            ...change.settings,
          }),
        );
      writes.push(
        tx
          .insert(editorialChanges)
          .values({ queueId, version, action: change.action, createdAt }),
      );
      if (before.queue)
        writes.push(
          tx
            .update(queues)
            .set({ version, ...change.settings })
            .where(eq(queues.id, queueId)),
        );
      for (const task of change.tasks) {
        const old = previous.get(task.id);
        previous.delete(task.id);
        if (old === task) continue;
        const state = {
          status: task.status,
          revision: task.revision,
          feedback: task.feedback ?? null,
          page: task.publication?.page ?? null,
          publishedOn: task.publication?.date ?? null,
        };
        if (old) {
          writes.push(
            tx
              .update(tasks)
              .set(state)
              .where(and(eq(tasks.queueId, queueId), eq(tasks.id, task.id))),
          );
        } else {
          const {
            id,
            primary,
            language,
            kind,
            host,
            priority,
            brief,
            suggestedPage,
          } = task;
          writes.push(
            tx.insert(tasks).values({
              id,
              queueId,
              primary,
              language,
              kind,
              host,
              priority,
              brief,
              suggestedPage,
              createdAt,
              ...state,
            }),
          );
        }
        if (task.draft && old?.revision !== task.revision) {
          writes.push(
            tx.insert(drafts).values({
              taskId: task.id,
              revision: task.revision,
              draft: task.draft,
              createdAt,
            }),
          );
        }
      }
      for (const id of previous.keys()) {
        writes.push(
          tx
            .delete(tasks)
            .where(and(eq(tasks.queueId, queueId), eq(tasks.id, id))),
        );
      }
      if (change.scan)
        writes.push(tx.insert(scans).values({ ...change.scan, queueId }));
      return writes;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError("CONFLICT");
    throw error;
  }
}

// Password-mode schedules require a live membership, active project and
// unchanged property. Project access is rechecked before each Google read.
async function due(now: string) {
  return db
    .select({
      queue: queues,
      organizationId: projects.organizationId,
      role: member.role,
    })
    .from(queues)
    .innerJoin(projects, eq(projects.id, queues.projectId))
    .innerJoin(
      member,
      and(
        eq(member.userId, queues.userId),
        eq(member.organizationId, projects.organizationId),
      ),
    )
    .innerJoin(
      gscConnections,
      and(
        eq(gscConnections.projectId, queues.projectId),
        eq(gscConnections.siteUrl, queues.property),
      ),
    )
    .where(and(isNull(projects.archivedAt), lte(queues.nextScan, now)))
    .orderBy(asc(queues.nextScan))
    .limit(3);
}

async function claim(queue: Queue, retry: string) {
  if (!queue.nextScan) return false;
  const rows = await db
    .update(queues)
    .set({ nextScan: retry })
    .where(
      and(
        eq(queues.id, queue.id),
        eq(queues.version, queue.version),
        eq(queues.nextScan, queue.nextScan),
      ),
    )
    .returning({ id: queues.id });
  return rows.length === 1;
}
async function fail(queue: Queue, retry: string) {
  await db
    .update(queues)
    .set({ lastFailure: new Date().toISOString() })
    .where(and(eq(queues.id, queue.id), eq(queues.nextScan, retry)));
}

export const EditorialRepository = {
  read,
  save,
  history,
  latestScan,
  due,
  claim,
  fail,
};
