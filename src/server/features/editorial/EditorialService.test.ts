import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { readFileSync } from "node:fs";
import { drizzle } from "drizzle-orm/sqlite-proxy";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { db } from "@/db";
import { enqueue } from "@/shared/editorial/agentTasks";
import {
  listEditorialTool,
  submitEditorialTool,
} from "@/server/mcp/tools/editorial";
import { makeToolContext } from "@/server/mcp/tools/tool-test-support";
import { EditorialService as service } from "./EditorialService";
import { EditorialRepository } from "./EditorialRepository";
import { scanEditorialQueues } from "./dailyScan";

const state = vi.hoisted(() => ({
  database: null as DatabaseSync | null,
  getConnection: vi.fn(),
  getPerformance: vi.fn(),
  getAccessibleProject: vi.fn(),
}));
vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("@/server/lib/runtime-env", () => ({
  getOptionalEnvValue: async () => "password",
}));
vi.mock("@/server/features/projects/services/ProjectService", () => ({
  ProjectService: state,
}));
vi.mock("@/server/features/gsc/services/GscService", () => ({
  GscService: state,
}));
vi.mock("@/db", () => ({
  db: drizzle(async (query, params, method) => {
    if (!state.database) throw new Error("No database");
    const stmt = state.database.prepare(query);
    const args = params.map((v: unknown): SQLInputValue => {
      if (typeof v === "string" || typeof v === "number" || v === null)
        return v;
      throw new Error("Unsupported parameter");
    });
    if (method === "run") {
      stmt.run(...args);
      return { rows: [] };
    }
    return { rows: stmt.all(...args).map((row) => Object.values(row)) };
  }),
}));
vi.mock("@/db/runBatch", () => ({
  runBatch: async (build: (tx: typeof db) => Promise<unknown>[]) => {
    state.database?.exec("BEGIN");
    try {
      for (const stmt of build(db)) await stmt;
      state.database?.exec("COMMIT");
    } catch (error) {
      state.database?.exec("ROLLBACK");
      throw error;
    }
  },
}));

const scope = {
  userId: "user_123",
  projectId: "project_1",
  property: "https://example.com/",
};
const term = {
  primary: "currency converter",
  language: "en" as const,
  host: "example.com",
  suggestedPage: null,
  kind: "Review CTR",
  brief: "Test brief",
  priority: 72,
};
const add = { type: "add" as const, items: [term] };
const args = { projectId: scope.projectId, limit: 1 };
const ctx = makeToolContext();
const enable = { type: "daily" as const, enabled: true };

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-10-12T12:00:00Z") });
  state.database = new DatabaseSync(":memory:");
  state.database.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE user(id text PRIMARY KEY);
    CREATE TABLE projects(id text PRIMARY KEY, organization_id text,archived_at text);
    CREATE TABLE member(user_id text,organization_id text, role text);
    CREATE TABLE audits(id text PRIMARY KEY,project_id text,start_url text,status text,started_at text);
    CREATE TABLE audit_pages(id text PRIMARY KEY,audit_id text,url text,title text,meta_description text,status_code integer,is_indexable integer,fetch_class text,canonical_url text,header_canonical_url text);
    CREATE TABLE gsc_connections(project_id text,site_url text);
    INSERT INTO user VALUES ('user_123'),('other');
    INSERT INTO projects VALUES ('project_1','org_123',NULL),('project_2','org_123',NULL);
    INSERT INTO member VALUES ('user_123','org_123','owner');
    INSERT INTO gsc_connections VALUES ('project_1','https://example.com/');
  `);
  state.database.exec(
    readFileSync("drizzle/sqlite/0085_editorial_queue.sql", "utf8"),
  );
  state.database.exec(
    readFileSync("drizzle/sqlite/0086_audit_documents.sql", "utf8"),
  );
  state.getConnection.mockResolvedValue({ siteUrl: scope.property });
  state.getAccessibleProject.mockResolvedValue({ id: scope.projectId });
  state.getPerformance.mockResolvedValue({ siteUrl: scope.property, rows: [] });
});
afterEach(() => {
  state.database?.close();
  vi.useRealTimers();
});

describe("editorial queue persistence", () => {
  it("scopes tasks and draft history by project, editor and current property", async () => {
    const [task] = enqueue([], [term]);
    const imported = {
      ...task,
      draft: "Existing",
      revision: 3,
      status: "Approved" as const,
    };
    const saved = await service.edit(scope, 0, {
      type: "migrate",
      tasks: [imported],
    });
    expect(saved.tasks[0]).toMatchObject(imported);
    expect(await service.history(scope, task.id)).toMatchObject([
      { revision: 3, draft: "Existing" },
    ]);
    for (const other of [
      { ...scope, userId: "other" },
      { ...scope, projectId: "project_2" },
    ]) {
      expect((await service.view(other)).tasks).toEqual([]);
      expect(await service.history(other, task.id)).toEqual([]);
    }
    state.getConnection.mockResolvedValue({ siteUrl: "sc-domain:example.com" });
    await expect(service.view(scope)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(
      (await service.view({ ...scope, property: "sc-domain:example.com" }))
        .tasks,
    ).toEqual([]);
  });

  it("rolls back an entire migration on a task ID collision", async () => {
    const { tasks } = await service.edit(scope, 0, add);
    const other = { ...scope, userId: "other" };
    const [fresh] = enqueue([], [{ ...term, primary: "fees" }]);
    await expect(
      service.edit(other, 0, { type: "migrate", tasks: [fresh, tasks[0]] }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await service.view(other)).toMatchObject({ tasks: [], version: 0 });
  });

  it("rejects stale writes even when the queue changes between reading and committing", async () => {
    await service.edit(scope, 0, add);
    const old = await EditorialRepository.read(scope);
    await service.edit(scope, 1, { type: "writer", enabled: true });
    await expect(
      EditorialRepository.save(scope, old, { action: "remove", tasks: [] }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await service.view(scope)).toMatchObject({
      version: 2,
      writer: true,
      tasks: [{ primary: term.primary }],
    });
  });

  it("requires project access and explicit opt-in for MCP reads and writes", async () => {
    const { tasks } = await service.edit(scope, 0, add);
    const reply = {
      projectId: scope.projectId,
      id: tasks[0].id,
      revision: 0,
      draft: "Draft one",
    };
    await expect(listEditorialTool.handler(args, ctx)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(submitEditorialTool.handler(reply, ctx)).rejects.toMatchObject(
      { code: "FORBIDDEN" },
    );
    await service.edit(scope, 1, { type: "writer", enabled: true });
    state.getAccessibleProject.mockResolvedValue(null);
    await expect(listEditorialTool.handler(args, ctx)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(submitEditorialTool.handler(reply, ctx)).rejects.toMatchObject(
      { code: "NOT_FOUND" },
    );
  });

  it("accepts MCP revisions, preserves earlier drafts and never overwrites approval", async () => {
    const { tasks } = await service.edit(scope, 0, add);
    const id = tasks[0].id;
    await service.edit(scope, 1, { type: "writer", enabled: true });
    const list = await listEditorialTool.handler(args, ctx);
    expect(list.structuredContent.markdown).toContain(id);
    const reply = {
      projectId: scope.projectId,
      id,
      revision: 0,
      draft: "First",
    };
    const saved = await submitEditorialTool.handler(reply, ctx);
    expect(saved.structuredContent).toMatchObject({
      status: "In review",
      revision: 1,
    });
    await service.edit(scope, 3, {
      type: "review",
      id,
      action: { type: "changes", feedback: "Add sources" },
    });
    await expect(submitEditorialTool.handler(reply, ctx)).rejects.toMatchObject(
      { code: "CONFLICT" },
    );
    await submitEditorialTool.handler(
      { ...reply, revision: 1, draft: "Second" },
      ctx,
    );
    await service.edit(scope, 5, {
      type: "review",
      id,
      action: { type: "approve" },
    });
    await expect(
      submitEditorialTool.handler({ ...reply, revision: 2 }, ctx),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await service.history(scope, id)).toMatchObject([
      { draft: "Second" },
      { draft: "First" },
    ]);
    await service.edit(scope, 6, { type: "remove", id });
    expect(
      state.database
        ?.prepare("SELECT count(*) AS n FROM editorial_drafts")
        .get()?.n,
    ).toBe(0);
  });
});

describe("daily discovery", () => {
  it("uses the latest comparable sample for updates and coverage reviews without copying page text", async () => {
    state.database?.exec(`INSERT INTO audits VALUES
      ('now','project_1','https://example.com/','completed','2026-10-08'),
      ('old','project_1','https://example.com/','completed','2026-10-01');
      INSERT INTO audit_pages VALUES
      ('oldPage','old','https://example.com/tool','Converter',NULL,200,1,'ok',NULL,NULL),
      ('newPage','now','https://example.com/tool','Converter',NULL,200,1,'ok',NULL,NULL),
      ('unrelated','now','https://example.com/cards','Cards',NULL,200,1,'ok',NULL,NULL);
      INSERT INTO audit_documents VALUES
      ('oldPage','abc','Old text',0,0,0),
      ('newPage','def','Currency converter guide. Confidential example.',0,0,0),
      ('unrelated','xyz','Our bank cards',0,0,0);`);
    await service.edit(scope, 0, enable);
    const metrics = { clicks: 8, impressions: 200, ctr: 0.04, position: 8 };
    state.getPerformance.mockResolvedValueOnce({
      siteUrl: scope.property,
      rows: [
        {
          ...metrics,
          keys: ["currency converter guide", scope.property + "tool"],
        },
        { ...metrics, keys: ["bank cards pricing", scope.property + "cards"] },
      ],
    });
    await scanEditorialQueues();
    const { tasks } = await service.view(scope);
    expect(tasks.map((t) => t.kind)).toEqual(
      expect.arrayContaining(["Check coverage", "Review update"]),
    );
    expect(tasks.find((t) => t.kind === "Review update")?.brief).toContain(
      "Audit passage matched",
    );
    expect(JSON.stringify(tasks)).not.toContain("Confidential example");
  });
  it("reads two final GSC windows once, adds a brief and reports weekly clicks", async () => {
    await service.edit(scope, 0, enable);
    const metrics = { clicks: 8, impressions: 200, ctr: 0.04, position: 8 };
    state.getPerformance
      .mockResolvedValueOnce({
        siteUrl: scope.property,
        rows: [
          { ...metrics, keys: ["convert currencies", scope.property + "tool"] },
        ],
      })
      .mockResolvedValueOnce({
        siteUrl: scope.property,
        rows: [
          { ...metrics, keys: ["2026-10-09"] },
          { ...metrics, keys: ["2026-10-02"], clicks: 3 },
        ],
      });
    await scanEditorialQueues();
    await scanEditorialQueues();
    const result = await service.view(scope);
    expect(result.tasks).toMatchObject([
      { primary: "convert currencies", status: "Queued" },
    ]);
    expect(result.report).toMatchObject({
      startDate: "2026-10-03",
      endDate: "2026-10-09",
      clicks: 8,
      priorClicks: 3,
      reportedDays: 1,
      added: 1,
    });
    expect(state.getPerformance).toHaveBeenCalledTimes(2);
    expect(state.getPerformance).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: scope.projectId,
        dataState: "final",
        startDate: "2026-09-12",
        rowLimit: 25000,
      }),
    );
    await service.edit(scope, result.version, enable);
    await scanEditorialQueues();
    expect(state.getPerformance).toHaveBeenCalledTimes(2);
  });

  it("keeps the queue unchanged if Google returns a different property", async () => {
    await service.edit(scope, 0, enable);
    state.getPerformance.mockResolvedValueOnce({
      siteUrl: "https://other.example/",
      rows: [],
    });
    await scanEditorialQueues();
    expect(await service.view(scope)).toMatchObject({
      tasks: [],
      report: null,
      version: 1,
    });
  });

  it("does not treat unreported days as zero clicks", async () => {
    await service.edit(scope, 0, enable);
    await scanEditorialQueues();
    expect((await service.view(scope)).report).toMatchObject({
      clicks: null,
      impressions: null,
      priorClicks: null,
      reportedDays: 0,
    });
  });

  it("keeps at most five new topics and preserves existing assignments on later days", async () => {
    const rows = [
      "carrots",
      "investments",
      "shoes",
      "flowers",
      "climate",
      "bicycles",
      "nutrition",
    ].map((keyword, index) => ({
      keys: [keyword, scope.property + keyword],
      clicks: 3,
      impressions: 300 + index,
      ctr: 0.01,
      position: 8,
    }));
    await service.edit(scope, 0, enable);
    for (let day = 0; day < 2; day++) {
      state.getPerformance.mockResolvedValueOnce({
        siteUrl: scope.property,
        rows,
      });
      await scanEditorialQueues();
      const result = await service.view(scope);
      expect(result.report?.added).toBe(day === 0 ? 5 : 2);
      expect(new Set(result.tasks.map((t) => t.primary)).size).toBe(
        day === 0 ? 5 : 7,
      );
      vi.advanceTimersByTime(86400000);
    }
  });

  it("skips disabled schedules and revoked membership", async () => {
    await service.edit(scope, 0, add);
    await scanEditorialQueues();
    await service.edit(scope, 1, enable);
    state.database?.exec("DELETE FROM member");
    await scanEditorialQueues();
    expect(state.getPerformance).not.toHaveBeenCalled();
  });

  it("checks changed project grants and backs off without calling Google", async () => {
    await service.edit(scope, 0, enable);
    state.getAccessibleProject.mockResolvedValue(null);
    await scanEditorialQueues();
    await scanEditorialQueues();
    expect(state.getAccessibleProject).toHaveBeenCalledTimes(1);
    expect(state.getPerformance).not.toHaveBeenCalled();
    expect((await service.view(scope)).lastFailure).toBeTruthy();
  });
});
