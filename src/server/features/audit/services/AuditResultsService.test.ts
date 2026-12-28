import { AuditRepository } from "../repositories/AuditRepository";
import { crawlPage } from "@/server/workflows/site-audit-workflow-helpers";
import { createCrawlThrottle } from "@/server/lib/audit/crawl-throttle";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuditResultsService } from "./AuditResultsService";

vi.mock("cloudflare:workers", () => ({ env: { DATABASE_PROVIDER: "d1" } }));
const { testDb, db } = await vi.hoisted(async () => {
  const { createAiVisibilityTestDb } =
    await import("@/server/features/ai-visibility/aiVisibilityTestDb");
  const { drizzle } = await import("drizzle-orm/libsql");
  const schema = await import("@/db/schema");
  const sqlite = await createAiVisibilityTestDb();
  return {
    testDb: sqlite,
    db: drizzle(sqlite.client, { schema }),
  };
});
vi.mock("@/db", () => ({ db }));
vi.mock("@/db/runBatch", () => ({
  runBatch: testDb.runBatch,
  DB_BATCH_SIZE: 100,
}));
vi.mock("@/server/lib/runtime-env", () => ({
  getOptionalEnvValue: async () => undefined,
}));

type PagesInput = Parameters<typeof AuditResultsService.getPages>[0];

const defaults: PagesInput = {
  auditId: "audit",
  page: 1,
  pageSize: 100,
  sort: "url",
  order: "asc",
  status: "all",
  fetchClass: "all",
  missingAlt: "all",
};

beforeEach(async () => {
  await testDb.seedProject();
  await testDb.client.executeMultiple(`
    INSERT INTO audits (id, project_id, started_by_user_id, start_url, status, config)
      VALUES ('audit', 'project', 'user', 'https://example.com/', 'completed', '{"maxPages":100,"lighthouseStrategy":"none"}');
    INSERT INTO audit_pages (id, audit_id, url, status_code, title, response_time_ms, fetch_class) VALUES
      ('a', 'audit', 'https://www.example.com/a', 200, 'Alpha', 100, 'ok'),
      ('b', 'audit', 'https://www.example.com/b', 200, NULL, NULL, 'ok'),
      ('c', 'audit', 'https://www.example.com/c', 301, NULL, 300, 'ok'),
      ('d', 'audit', 'https://www.example.com/d_x', NULL, NULL, NULL, 'blocked');
    INSERT INTO audit_issues (id, audit_id, page_id, page_url, issue_type, severity) VALUES
      ('i1', 'audit', 'b', 'https://www.example.com/b', 'missing-title', 'critical'),
      ('i2', 'audit', 'a', 'https://www.example.com/a', 'thin-content', 'warning'),
      ('i3', 'audit', 'b', 'https://www.example.com/b', 'thin-content', 'warning'),
      ('i4', 'audit', 'a', 'https://www.example.com/a', 'a-note', 'info');
  `);
});

describe("AuditResultsService", () => {
  it("refuses an audit from another project", async () => {
    await expect(
      AuditResultsService.getPages(defaults, "other-project"),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("summarizes the audit without listing its rows", async () => {
    const summary = await AuditResultsService.getSummary("audit", "project");

    expect(summary).toMatchObject({
      pageCount: 4,
      issueCount: 4,
      fetchClassCounts: { ok: 3, blocked: 1, rate_limited: 0, error: 0 },
      averageResponseMs: 100,
      canonicalHost: "www.example.com",
    });
    expect(summary.issueGroups).toEqual(
      expect.arrayContaining([
        { issueType: "missing-title", severity: "critical", count: 1 },
        { issueType: "thin-content", severity: "warning", count: 2 },
      ]),
    );
  });

  it("lists issues critical first, whatever their type", async () => {
    const issues = await AuditResultsService.getIssues(
      { auditId: "audit", page: 1, pageSize: 10 },
      "project",
    );
    expect(issues.map((issue) => issue.id)).toEqual(["i1", "i2", "i3", "i4"]);
  });

  it("filters, sorts blanks last in both directions, and pages in SQL", async () => {
    const urls = async (input: Partial<PagesInput>) =>
      (
        await AuditResultsService.getPages({ ...defaults, ...input }, "project")
      ).rows.map((row) => row.url.slice(-3));

    expect(await urls({ sort: "responseTimeMs", order: "desc" })).toEqual([
      "m/c",
      "m/a",
      "m/b",
      "d_x",
    ]);
    expect(await urls({ sort: "statusCode", order: "asc" })).toEqual([
      "m/a",
      "m/b",
      "m/c",
      "d_x",
    ]);
    // "_" is literal, not a LIKE wildcard.
    expect(await urls({ query: "D_X" })).toEqual(["d_x"]);
    expect(await urls({ status: "ok" })).toEqual(["m/a", "m/b"]);

    const page2 = await AuditResultsService.getPages(
      { ...defaults, page: 2, pageSize: 3 },
      "project",
    );
    expect(page2).toMatchObject({ totalCount: 4, rows: [{ id: "d" }] });

    const flagged = await AuditResultsService.getPages(defaults, "project");
    expect(
      flagged.rows.filter((row) => row.missingTitle).map((row) => row.id),
    ).toEqual(["b"]);
  });
});

describe("site audit samples", () => {
  const address = "https://www.example.com/converter";
  async function capture(
    html: string,
    headers: Record<string, string> = {},
    url = address,
  ) {
    const request = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(html, {
        headers: { "content-type": "text/html", ...headers },
      }),
    );
    try {
      const page = await crawlPage(
        url,
        0,
        true,
        createCrawlThrottle(Date.now() + 90000),
      );
      expect(request).toHaveBeenCalledTimes(1);
      if (!page || page.fetchClass !== "ok")
        throw new Error("Expected an HTML page");
      return page;
    } finally {
      request.mockRestore();
    }
  }
  const html = `<html><head><title>Title</title>
   <script type="application/ld+json">{"@graph":[{"@type":["Article","https://schema.org/Product"],"secret":"hidden"}]}</script></head>
   <body><nav>Menu <a href="/app#info">Download <b>app</b></a></nav>
   <h1>Rates</h1><h3>About <i>fees</i></h3><p>First &amp; second.</p>
   <aside>Extra</aside><section hidden>Private</section><p data-nosnippet>Secret</p>
   <form><input value="token">Password</form><script>TRACKER</script><footer>Footer</footer>
   <nav><a href="/app">Again</a><a href="/other?debug=1">Other</a><a href="https://external.example/">Offsite</a></nav></body></html>`;
  const read = () =>
    AuditResultsService.getDocuments("project", "audit", [address]);
  it("extracts visible blocks, ordered headings, distinct anchors and type names in one fetch", async () => {
    const page = await capture(html);
    expect(page.document?.body).toBe("Rates\nAbout fees\nFirst & second.");
    expect(page.document?.items).toEqual([
      { kind: "H1", label: "Rates", target: null },
      { kind: "H3", label: "About fees", target: null },
      {
        kind: "link",
        label: "Download app",
        target: "https://www.example.com/app",
      },
      { kind: "schema", label: "Article", target: null },
      { kind: "schema", label: "Product", target: null },
    ]);
    expect(page.document?.fingerprint).toHaveLength(64);
  });
  it("updates the sample on retry and removes stale evidence on a later noindex response", async () => {
    const page = await capture(html);
    const write = async (input: typeof page) =>
      AuditRepository.insertCrawledBatch(
        "audit",
        [{ ...input, id: "retry" }],
        [],
      );
    await write(page);
    await write(page);
    const initial = await read();
    expect(initial.rows).toHaveLength(1);
    expect(initial.rows[0]).toMatchObject({
      changed: null,
      items: page.document?.items,
    });
    await write(await capture("<p>Changed copy</p>"));
    const changed = (await read()).rows[0];
    expect(changed.fingerprint).not.toBe(initial.rows[0].fingerprint);
    expect(changed.items).toEqual([]);
    await write(await capture(html, { "x-robots-tag": "noindex" }));
    expect((await read()).rows).toEqual([]);
  });
  it("limits comparisons to a completed audit of the same project and start URL", async () => {
    const page = await capture(html);
    await testDb.client.executeMultiple(`
   INSERT INTO audits(id,project_id,started_by_user_id,start_url,status,started_at) VALUES
    ('prior','project','user','https://example.com/','completed','2020-01-01'),
    ('other','project','user','https://example.com/sub/','completed','2021-01-01'),
    ('pending','project','user','https://example.com/','running','2022-01-01');`);
    await AuditRepository.insertCrawledBatch(
      "prior",
      [{ ...page, id: "previous" }],
      [],
    );
    await AuditRepository.insertCrawledBatch("audit", [page], []);
    expect(await read()).toMatchObject({
      previous: "2020-01-01",
      rows: [{ changed: false }],
    });
    const revised = await capture(html.replace("Download", "Install"));
    await AuditRepository.insertCrawledBatch(
      "audit",
      [{ ...revised, id: page.id }],
      [],
    );
    expect((await read()).rows[0].changed).toBe(true);
    await expect(
      AuditResultsService.getDocuments("elsewhere", "audit", []),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      AuditResultsService.getDocuments("project", "pending", []),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await testDb.client.execute("DELETE FROM audits");
    for (const table of ["audit_documents", "audit_document_items"]) {
      expect(
        (await testDb.client.execute("SELECT count(*) FROM " + table))
          .rows[0][0],
      ).toBe(0);
    }
  });
  it("keeps restricted responses, parameterized pages and alternate canonicals out of storage", async () => {
    expect(
      (await capture(html, { "cache-control": "private" })).document,
    ).toBeUndefined();
    expect(
      (await capture(html, { "x-robots-tag": "nosnippet" })).document,
    ).toBeUndefined();
    expect(
      (await capture('<meta name="robots" content="noindex">' + html)).document,
    ).toBeUndefined();
    expect(
      (await capture('<link rel="canonical" href="/other">' + html)).document,
    ).toBeUndefined();
    expect(
      (await capture(html, {}, address + "?ref=test")).document,
    ).toBeUndefined();
  });
  it("retains partial evidence while flagging large text, link caps and malformed JSON-LD", async () => {
    const anchors = Array.from(
      { length: 72 },
      (_, i) => '<a href="/p/' + i + '">Link</a>',
    ).join("");
    const page = await capture(
      '<script type="application/ld+json">{</script><nav>' +
        anchors +
        "</nav><p>" +
        "X".repeat(13000) +
        "</p>",
    );
    expect(page.document).toMatchObject({
      truncated: true,
      partialLinks: true,
      partialSchema: true,
    });
    expect(page.document?.body).toHaveLength(12000);
    await AuditRepository.insertCrawledBatch("audit", [page], []);
    expect((await read()).rows[0].items).toHaveLength(64);
  });
});
