import { z } from "zod";
import { hasOrgPermission } from "@/lib/org-permissions";
import type { EnsuredUserContext } from "@/middleware/ensure-user/types";
import { getOptionalEnvValue as env } from "@/server/lib/runtime-env";
import { DataRefreshClaimRepository } from "@/server/features/dashboard/repositories/DataRefreshClaimRepository";
import { safeHttpUrl } from "@/shared/safe-url";
import {
  defaultMapping,
  emdashDraft,
  mappingSchema,
  publicationContent,
  sendDraftSchema,
  type SendDraft,
} from "@/shared/cmsDraft";

type Context = Pick<EnsuredUserContext, "role" | "organizationId"> & {
  projectId: string;
};
type Target = Pick<SendDraft, "provider" | "site" | "mapping">;

async function config(
  ctx: Context,
  readOnly = false,
): Promise<{ target: Target; authorization: string } | null> {
  if (
    !hasOrgPermission(ctx.role, { integration: ["manage"] }) ||
    (await env("AUTH_MODE")) !== "password" ||
    (await env("OPENSEO_CMS_PROJECT_ID")) !== ctx.projectId
  )
    return null;
  const address = safeHttpUrl(await env("OPENSEO_CMS_URL"));
  if (
    !address ||
    address.length > 1024 ||
    !/^https:\/\//i.test(address) ||
    /[\\?#\s]/.test(address)
  )
    return null;
  const site = new URL(address).href.replace(/\/+$/, "");
  const provider = (await env("OPENSEO_CMS_PROVIDER")) ?? "emdash";
  if (readOnly && provider !== "emdash") return null;
  if (provider === "wordpress") {
    const user = await env("WORDPRESS_USER");
    const password = await env("WORDPRESS_APP_PASSWORD");
    if (!user || !password || /[:\r\n]/.test(user)) return null;
    const bytes = new TextEncoder().encode(user + ":" + password);
    return {
      target: { site, provider, mapping: defaultMapping },
      authorization: "Basic " + btoa(String.fromCharCode(...bytes)),
    };
  }
  if (provider !== "emdash") return null;
  const token =
    (readOnly ? await env("EMDASH_READ_TOKEN") : undefined) ??
    (await env("EMDASH_TOKEN"));
  const result = mappingSchema.safeParse({
    collection: (await env("EMDASH_COLLECTION")) ?? defaultMapping.collection,
    title: (await env("EMDASH_TITLE_FIELD")) ?? defaultMapping.title,
    body: (await env("EMDASH_BODY_FIELD")) ?? defaultMapping.body,
  });
  if (!token || /\s/.test(token) || !result.success) return null;
  return {
    target: { site, provider, mapping: result.data },
    authorization: "Bearer " + token,
  };
}
export function emdashReader(ctx: Context) {
  return config(ctx, true);
}

export async function cmsDestination(ctx: Context) {
  return (await config(ctx))?.target ?? null;
}
function escapeHtml(s: string) {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
function wordpressDraft(
  content: NonNullable<ReturnType<typeof publicationContent>>,
) {
  const html = content.rows
    .map((row) => {
      const tag =
        row.heading === "##" ? "h2" : row.heading === "###" ? "h3" : "p";
      const refs = row.urls
        .map(
          (url) =>
            ' <a href="' +
            escapeHtml(url) +
            '">' +
            escapeHtml(new URL(url).hostname) +
            "</a>",
        )
        .join("");
      return "<" + tag + ">" + escapeHtml(row.clean) + refs + "</" + tag + ">";
    })
    .join("\n");
  return {
    status: "draft",
    slug: content.slug,
    title: escapeHtml(content.headline),
    excerpt: escapeHtml(content.seo.description),
    content: html,
  };
}
const created = z.object({
  success: z.literal(true),
  data: z.object({
    item: z.object({
      id: z.string().min(1).max(160),
      status: z.literal("draft"),
      slug: z.string(),
      type: z.string(),
      data: z.record(z.string(), z.unknown()),
      seo: z
        .object({
          title: z.string().nullish(),
          description: z.string().nullish(),
        })
        .nullish(),
    }),
  }),
});
const wpCreated = z.object({
  status: z.literal("draft"),
  id: z.number().int().positive(),
});
type Result =
  | { status: "created"; id: string; seoSaved: boolean }
  | {
      status:
        | "disabled"
        | "invalid"
        | "busy"
        | "denied"
        | "conflict"
        | "unknown";
    };
export async function sendCmsDraft(
  ctx: Context,
  input: SendDraft,
): Promise<Result> {
  const parsed = sendDraftSchema.safeParse(input);
  if (!parsed.success) return { status: "invalid" };
  const data = parsed.data;
  const settings = await config(ctx);
  if (!settings || ctx.projectId !== data.projectId)
    return { status: "disabled" };
  const { provider, site, mapping } = settings.target;
  if (
    provider !== data.provider ||
    site !== data.site ||
    mapping.body !== data.mapping.body ||
    mapping.title !== data.mapping.title ||
    mapping.collection !== data.mapping.collection
  )
    return { status: "disabled" };
  const article = publicationContent(data);
  if (!article) return { status: "invalid" };
  const em = provider === "emdash";
  const url =
    site +
    (em
      ? "/_emdash/api/content/" + mapping.collection
      : "/wp-json/wp/v2/posts");
  const body = em ? emdashDraft(article, mapping) : wordpressDraft(article);
  const key = "cms-draft:" + ctx.projectId;
  const lease = await DataRefreshClaimRepository.claim(key, ctx.organizationId);
  if (!lease) return { status: "busy" };
  try {
    const res = await fetch(url, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(20000),
      headers: {
        "Content-Type": "application/json",
        Authorization: settings.authorization,
        ...(em ? { "X-EmDash-Request": "1" } : {}),
      },
      body: JSON.stringify(body),
    });
    if (res.status === 401 || res.status === 403) return { status: "denied" };
    if (res.status === 409) return { status: "conflict" };
    if (res.status === 400 || res.status === 422) return { status: "invalid" };
    if (res.status !== 201) return { status: "unknown" };
    const raw: unknown = await res.json();
    if (!em)
      return {
        status: "created",
        id: String(wpCreated.parse(raw).id),
        seoSaved: false,
      };
    const item = created.parse(raw).data.item;
    const storedBody = item.data[mapping.body];
    if (
      item.type !== mapping.collection ||
      item.slug !== data.slug ||
      item.data[mapping.title] !== article.headline ||
      !Array.isArray(storedBody) ||
      storedBody.length !== article.rows.length
    )
      return { status: "unknown" };
    return {
      status: "created",
      id: item.id,
      seoSaved:
        item.seo?.title === article.seo.title &&
        item.seo.description === article.seo.description,
    };
  } catch {
    return { status: "unknown" };
  } finally {
    await DataRefreshClaimRepository.finish(key, lease, 30000).catch(
      () => undefined,
    );
  }
}
