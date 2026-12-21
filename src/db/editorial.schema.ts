import {
  sqliteTable,
  text,
  integer,
  primaryKey,
  uniqueIndex,
  index,
} from "drizzle-orm/sqlite-core";
import { projects } from "./app.schema";
import { user } from "./better-auth-schema";

export const editorialQueues = sqliteTable(
  "editorial_queues",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    property: text("property").notNull(),
    version: integer("version").notNull(),
    writer: integer("writer").notNull().default(0),
    nextScan: text("next_scan"),
    lastFailure: text("last_failure"),
  },
  (t) => [
    uniqueIndex("editorial_owner").on(t.projectId, t.userId, t.property),
    index("editorial_due").on(t.nextScan),
    index("editorial_user").on(t.userId),
  ],
);

// The unique sequence number serializes competing edits in a single DB batch.
export const editorialChanges = sqliteTable(
  "editorial_changes",
  {
    queueId: text("queue_id")
      .notNull()
      .references(() => editorialQueues.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    action: text("action").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.queueId, t.version] })],
);

export const editorialTasks = sqliteTable(
  "editorial_tasks",
  {
    id: text("id").primaryKey(),
    queueId: text("queue_id")
      .notNull()
      .references(() => editorialQueues.id, { onDelete: "cascade" }),
    primary: text("primary_term").notNull(),
    language: text("language").notNull(),
    brief: text("brief").notNull(),
    kind: text("kind").notNull(),
    priority: integer("priority"),
    host: text("host").notNull(),
    suggestedPage: text("suggested_page"),
    status: text("status").notNull(),
    revision: integer("revision").notNull(),
    feedback: text("feedback"),
    page: text("page"),
    publishedOn: text("published_on"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("editorial_queue_tasks").on(t.queueId)],
);

export const editorialDrafts = sqliteTable(
  "editorial_drafts",
  {
    taskId: text("task_id")
      .notNull()
      .references(() => editorialTasks.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull(),
    draft: text("draft").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.taskId, t.revision] })],
);

export const editorialScans = sqliteTable(
  "editorial_scans",
  {
    queueId: text("queue_id")
      .notNull()
      .references(() => editorialQueues.id, { onDelete: "cascade" }),
    endDate: text("end_date").notNull(),
    startDate: text("start_date").notNull(),
    added: integer("added").notNull(),
    clicks: integer("clicks"),
    impressions: integer("impressions"),
    priorClicks: integer("prior_clicks"),
    reportedDays: integer("reported_days").notNull(),
    priorDays: integer("prior_days").notNull(),
  },
  (t) => [primaryKey({ columns: [t.queueId, t.endDate] })],
);
