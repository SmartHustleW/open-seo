import { z } from "zod";
import { afterEach, beforeEach, it, expect, vi } from "vitest";
import { defaultMapping, type SendDraft } from "@/shared/cmsDraft";
import { cmsDestination, sendCmsDraft } from "./cmsDraft";
const { claim, finish } = vi.hoisted(() => ({
  claim: vi.fn(),
  finish: vi.fn(),
}));
vi.mock(
  "@/server/features/dashboard/repositories/DataRefreshClaimRepository",
  () => ({ DataRefreshClaimRepository: { claim, finish } }),
);
vi.mock("cloudflare:workers", () => ({ env: {} }));
const site = "https://cms.example/blog";
const context = { role: "owner", projectId: "project", organizationId: "org" };
const config = {
  AUTH_MODE: "password",
  OPENSEO_CMS_PROVIDER: "emdash",
  OPENSEO_CMS_URL: site,
  OPENSEO_CMS_PROJECT_ID: "project",
  EMDASH_TOKEN: "private-token",
};
const http = vi.fn<typeof fetch>();
const request: SendDraft = {
  projectId: "project",
  provider: "emdash",
  site,
  mapping: defaultMapping,
  reviewed: true,
  slug: "ski-lessons",
  title: "Ski classes",
  description: "Choose a class",
  text: "# Lessons\n## Options\nChoose an instructor.\n### Groups\nGroups of 6. <https://school.example/about>",
};
beforeEach(() => {
  for (const [key, value] of Object.entries(config)) vi.stubEnv(key, value);
  vi.stubGlobal("fetch", http);
  claim.mockResolvedValue("lease");
  finish.mockResolvedValue(undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("sends Portable Text to the configured collection, preserves attribution and confirms SEO separately", async () => {
  vi.stubEnv("EMDASH_COLLECTION", "news");
  vi.stubEnv("EMDASH_BODY_FIELD", "body");
  const mapping = { ...defaultMapping, collection: "news", body: "body" };
  expect(await cmsDestination(context)).toEqual({
    provider: "emdash",
    site,
    mapping,
  });
  http.mockImplementationOnce(async (url, opts) => {
    expect(url).toBe(site + "/_emdash/api/content/news");
    expect(opts).toMatchObject({
      method: "POST",
      redirect: "error",
      headers: {
        Authorization: "Bearer private-token",
        "X-EmDash-Request": "1",
      },
    });
    const payload = sentBody(opts?.body);
    expect(payload).toMatchObject({
      status: "draft",
      slug: "ski-lessons",
      seo: { title: "Ski classes", description: "Choose a class" },
      data: {
        title: "Lessons",
        body: [
          { style: "h2" },
          { style: "normal" },
          { style: "h3" },
          {
            style: "normal",
            markDefs: [
              {
                _type: "link",
                href: "https://school.example/about",
                _key: "l3x0",
              },
            ],
            children: [{ text: "Groups of 6." }, { marks: ["l3x0"] }],
          },
        ],
      },
    });
    return Response.json(
      {
        success: true,
        data: { item: { ...payload, type: "news", id: "post" } },
      },
      { status: 201 },
    );
  });
  expect(await sendCmsDraft(context, { ...request, mapping })).toEqual({
    status: "created",
    id: "post",
    seoSaved: true,
  });
  expect(http).toHaveBeenCalledTimes(1);
  expect(finish).toHaveBeenCalledWith("cms-draft:project", "lease", 30000);
});
it("confirms a new draft even if a collection ignores SEO", async () => {
  http.mockResolvedValueOnce(
    Response.json(
      {
        success: true,
        data: {
          item: {
            type: "posts",
            slug: request.slug,
            id: "post",
            status: "draft",
            data: { title: "Lessons", content: [{}, {}, {}, {}] },
          },
        },
      },
      { status: 201 },
    ),
  );
  expect(await sendCmsDraft(context, request)).toEqual({
    status: "created",
    id: "post",
    seoSaved: false,
  });
});
it("rejects anonymous mode, other projects, members and non-HTTPS sites", async () => {
  expect(await cmsDestination({ ...context, role: "member" })).toBeNull();
  expect(await cmsDestination({ ...context, projectId: "other" })).toBeNull();
  vi.stubEnv("OPENSEO_CMS_URL", "http://cms.example");
  expect(await cmsDestination(context)).toBeNull();
  vi.stubEnv("OPENSEO_CMS_URL", site);
  vi.stubEnv("AUTH_MODE", "local_noauth");
  expect(await cmsDestination(context)).toBeNull();
});
it("blocks changed destinations and unreviewable text before sending", async () => {
  for (const change of [
    { site: "https://elsewhere.example" },
    { provider: "wordpress" as const },
    { text: request.text + "\n[VERIFY]" },
    { text: "# Title\n## Offer\nCosts $10." },
  ]) {
    expect(
      (await sendCmsDraft(context, { ...request, ...change })).status,
    ).not.toBe("created");
  }
  expect(http).not.toHaveBeenCalled();
  expect(claim).not.toHaveBeenCalled();
});
it("blocks concurrent writes", async () => {
  claim.mockResolvedValueOnce(null);
  expect(await sendCmsDraft(context, request)).toEqual({ status: "busy" });
  expect(http).not.toHaveBeenCalled();
});
it.each([
  [401, "denied"],
  [409, "conflict"],
  [503, "unknown"],
  [201, "unknown"],
] as const)(
  "redacts ambiguous or failed responses with HTTP %i",
  async (status, expected) => {
    http.mockResolvedValueOnce(
      Response.json({ error: "sensitive details" }, { status }),
    );
    expect(await sendCmsDraft(context, request)).toEqual({ status: expected });
    expect(http).toHaveBeenCalledTimes(1);
  },
);
it("creates only WordPress drafts with explicit provider configuration", async () => {
  vi.stubEnv("OPENSEO_CMS_PROVIDER", "wordpress");
  vi.stubEnv("WORDPRESS_USER", "writer");
  vi.stubEnv("WORDPRESS_APP_PASSWORD", "test");
  http.mockResolvedValueOnce(
    Response.json({ status: "draft", id: 21 }, { status: 201 }),
  );
  const result = await sendCmsDraft(context, {
    ...request,
    provider: "wordpress",
  });
  expect(result).toEqual({ status: "created", id: "21", seoSaved: false });
  const [url, options] = http.mock.calls[0];
  expect(url).toBe(site + "/wp-json/wp/v2/posts");
  expect(options?.headers).toMatchObject({
    Authorization: "Basic " + btoa("writer:test"),
  });
  expect(sentBody(options?.body)).toMatchObject({
    title: "Lessons",
    status: "draft",
    excerpt: "Choose a class",
  });
});

function sentBody(body: unknown) {
  if (typeof body !== "string") throw new Error("Expected a JSON request");
  return z.record(z.string(), z.unknown()).parse(JSON.parse(body));
}
