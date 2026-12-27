import { afterEach, beforeEach, it, expect, vi } from "vitest";
import { cmsDestination } from "./cmsDraft";
import { readEmdash } from "./emdashRead";
vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock(
  "@/server/features/dashboard/repositories/DataRefreshClaimRepository",
  () => ({ DataRefreshClaimRepository: {} }),
);
const ctx = { role: "owner", projectId: "project", organizationId: "org" };
const http = vi.fn<typeof fetch>();
const config = {
  AUTH_MODE: "password",
  OPENSEO_CMS_PROVIDER: "emdash",
  OPENSEO_CMS_PROJECT_ID: "project",
  OPENSEO_CMS_URL: "https://cms.example",
  EMDASH_READ_TOKEN: "read-only",
  EMDASH_PUBLIC_PATTERN: "https://example.com/{locale}/blog/{slug}",
};
const block = {
  _type: "block",
  style: "h2",
  children: [{ text: "Ski " }, { text: "lessons" }],
  markDefs: [
    { _type: "link", href: "../guide/?x=1#intro" },
    { _type: "link", href: "https://other.example" },
  ],
};
const entry = {
  id: "1",
  slug: "winter/ski lessons",
  type: "posts",
  locale: "en",
  status: "published",
  updatedAt: "2026-05-01T12:00:00Z",
  data: { title: "Page", content: [block] },
};
function batch(items: unknown[], nextCursor?: string) {
  return Response.json({ success: true, data: { items, nextCursor } });
}
beforeEach(() => {
  for (const [key, value] of Object.entries(config)) vi.stubEnv(key, value);
  vi.stubEnv("EMDASH_TOKEN", undefined);
  vi.stubGlobal("fetch", http);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
it("reads live Portable Text with the dedicated token across cursors and skips drafts and duplicates", async () => {
  expect(await cmsDestination(ctx)).toBeNull();
  vi.stubEnv("EMDASH_TOKEN", "write-token");
  http.mockResolvedValueOnce(
    batch(
      [
        {
          ...entry,
          liveData: entry.data,
          draftRevisionId: "v2",
          data: { title: "not public", content: [] },
        },
        { ...entry, id: "2", status: "draft" },
      ],
      "a+b",
    ),
  );
  http.mockResolvedValueOnce(
    batch([entry, { ...entry, id: "3", type: "news" }]),
  );
  const result = await readEmdash(ctx);
  expect(result).toMatchObject({
    status: "ready",
    skipped: 3,
    truncated: false,
    articles: [
      {
        title: "Page",
        pending: true,
        url: "https://example.com/en/blog/winter/ski%20lessons",
        headings: ["Ski lessons"],
        links: ["https://example.com/en/blog/guide"],
        body: "Ski lessons",
      },
    ],
  });
  expect(JSON.stringify(result)).not.toMatch(/token|not public|read-only/);
  expect(http).toHaveBeenCalledTimes(2);
  expect(http.mock.calls[1][0]).toEqual(
    new URL(
      "https://cms.example/_emdash/api/content/posts?status=published&limit=50&cursor=a%2Bb",
    ),
  );
  expect(http.mock.calls[0][1]).toMatchObject({
    method: "GET",
    redirect: "error",
    headers: { Authorization: "Bearer read-only" },
  });
});
it("fails closed for the wrong project, role, provider or auth mode", async () => {
  expect(await readEmdash({ ...ctx, projectId: "wrong" })).toEqual({
    status: "disabled",
  });
  expect(await readEmdash({ ...ctx, role: "member" })).toEqual({
    status: "disabled",
  });
  vi.stubEnv("OPENSEO_CMS_PROVIDER", "wordpress");
  expect(await readEmdash(ctx)).toEqual({ status: "disabled" });
  vi.stubEnv("OPENSEO_CMS_PROVIDER", "emdash");
  vi.stubEnv("AUTH_MODE", "local_noauth");
  expect(await readEmdash(ctx)).toEqual({ status: "disabled" });
  expect(http).not.toHaveBeenCalled();
});
it("marks ambiguous URLs, invalid slugs, unsupported blocks and repeated cursors", async () => {
  http.mockResolvedValueOnce(batch([entry, { ...entry, id: "2" }], "repeat"));
  http.mockResolvedValueOnce(
    batch(
      [
        {
          ...entry,
          id: "3",
          slug: "../news",
          data: { title: "Test", content: [{ _type: "embed" }] },
        },
      ],
      "repeat",
    ),
  );
  expect(await readEmdash(ctx)).toMatchObject({
    truncated: true,
    articles: [{ url: null }, { url: null }, { url: null, partial: true }],
  });
  expect(http).toHaveBeenCalledTimes(2);
});
it("never guesses a public URL or returns an error body", async () => {
  vi.stubEnv("EMDASH_PUBLIC_PATTERN", undefined);
  http
    .mockResolvedValueOnce(batch([entry]))
    .mockResolvedValueOnce(new Response("private", { status: 403 }))
    .mockResolvedValueOnce(Response.json({ items: [] }));
  expect(await readEmdash(ctx)).toMatchObject({ articles: [{ url: null }] });
  expect(await readEmdash(ctx)).toEqual({ status: "denied" });
  expect(await readEmdash(ctx)).toEqual({ status: "unavailable" });
});
it("bounds the read to ten batches", async () => {
  for (let i = 0; i < 10; i++) http.mockResolvedValueOnce(batch([], String(i)));
  expect(await readEmdash(ctx)).toMatchObject({ truncated: true });
  expect(http).toHaveBeenCalledTimes(10);
});
