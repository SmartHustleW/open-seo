import { z } from "zod";
import { safeHttpUrl } from "@/shared/safe-url";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";
import { emdashReader } from "./cmsDraft";

const fields = z.record(z.string(), z.unknown());
const entry = z.object({
  id: z.string().min(1).max(200),
  type: z.string(),
  status: z.string(),
  slug: z.string().max(512).nullable(),
  locale: z.string().max(40).nullish(),
  updatedAt: z.string(),
  data: fields,
  liveData: fields.nullish(),
  draftRevisionId: z.string().nullish(),
});
const response = z.object({
  success: z.literal(true),
  data: z.object({
    items: z.array(z.unknown()).max(50),
    nextCursor: z.string().max(2048).nullish(),
    total: z.number().nonnegative().optional(),
  }),
});
const block = z.object({
  _type: z.literal("block"),
  style: z.string().optional(),
  children: z.array(z.object({ text: z.string().optional() }).passthrough()),
  markDefs: z.array(z.unknown()).optional(),
});
const link = z.object({ _type: z.literal("link"), href: z.string() });

function publicUrl(pattern: string | undefined, item: z.infer<typeof entry>) {
  if (
    !pattern ||
    !item.slug ||
    pattern.split("{slug}").length !== 2 ||
    (pattern.includes("{locale}") && !item.locale)
  )
    return null;
  const parts = item.slug.split("/");
  if (
    parts.some((p) => !p || p === "." || p === "..") ||
    /[?#\\]/.test(item.slug) ||
    (item.locale && !/^[\w-]+$/.test(item.locale))
  )
    return null;
  const path = pattern
    .replace("{slug}", parts.map(encodeURIComponent).join("/"))
    .replaceAll("{locale}", item.locale ?? "");
  if (
    !/^https:\/\/[^/{}]+\//i.test(pattern) ||
    /[{}?#\\\s]/.test(path) ||
    !safeHttpUrl(path)
  )
    return null;
  return new URL(path).href;
}
function normalizeItem(
  item: z.infer<typeof entry>,
  mapping: { title: string; body: string },
  pattern?: string,
) {
  const values = item.liveData ?? item.data;
  const title = values[mapping.title];
  const blocks = values[mapping.body];
  if (typeof title !== "string" || !title.trim() || !Array.isArray(blocks))
    return null;
  const url = publicUrl(pattern, item);
  const paragraphs: string[] = [],
    headings: string[] = [];
  const links = new Set<string>();
  let partial = false,
    chars = 0;
  for (const raw of blocks) {
    if (chars >= 30000) {
      partial = true;
      break;
    }
    const parsed = block.safeParse(raw);
    if (!parsed.success) {
      partial = true;
      continue;
    }
    const row = parsed.data;
    const text = row.children
      .map((c) => c.text ?? "")
      .join("")
      .trim();
    if (text) {
      if (text.length + chars > 30000) partial = true;
      paragraphs.push(text.slice(0, 30000 - chars));
      chars += text.length;
      if (/^h[1-6]$/.test(row.style ?? "") && headings.length < 20)
        headings.push(text.slice(0, 160));
    }
    if (url)
      for (const mark of row.markDefs ?? []) {
        const ref = link.safeParse(mark);
        if (
          !ref.success ||
          !ref.data.href.trim() ||
          !URL.canParse(ref.data.href, url)
        )
          continue;
        const target = new URL(ref.data.href, url);
        if (target.origin !== new URL(url).origin) continue;
        links.add(target.origin + target.pathname.replace(/\/$/, ""));
      }
  }
  return {
    id: item.id,
    title: title.trim().slice(0, 240),
    url,
    locale: item.locale ?? null,
    updatedAt: Number.isFinite(Date.parse(item.updatedAt))
      ? new Date(item.updatedAt).toISOString().slice(0, 10)
      : null,
    headings,
    body: paragraphs.join("\n"),
    links: [...links],
    partial,
    pending: !!item.draftRevisionId,
  };
}
export type IndexedArticle = NonNullable<ReturnType<typeof normalizeItem>>;

export async function readEmdash(ctx: Parameters<typeof emdashReader>[0]) {
  const settings = await emdashReader(ctx);
  if (!settings) return { status: "disabled" as const };
  const { site, mapping } = settings.target;
  const pattern = await getOptionalEnvValue("EMDASH_PUBLIC_PATTERN");
  const ids = new Set<string>(),
    cursors = new Set<string>();
  const articles: IndexedArticle[] = [];
  let cursor: string | undefined,
    skipped = 0,
    total: number | undefined;
  const signal = AbortSignal.timeout(25000);
  try {
    for (let i = 0; i < 10; i++) {
      const url = new URL(site + "/_emdash/api/content/" + mapping.collection);
      url.searchParams.set("status", "published");
      url.searchParams.set("limit", "50");
      if (cursor) url.searchParams.set("cursor", cursor);
      const res = await fetch(url, {
        method: "GET",
        signal,
        redirect: "error",
        headers: {
          Authorization: settings.authorization,
          Accept: "application/json",
        },
      });
      if (res.status === 401 || res.status === 403)
        return { status: "denied" as const };
      if (!res.ok) return { status: "unavailable" as const };
      const { data } = response.parse(await res.json());
      total ??= data.total;
      for (const row of data.items) {
        const parsed = entry.safeParse(row);
        if (
          !parsed.success ||
          parsed.data.type !== mapping.collection ||
          parsed.data.status !== "published" ||
          ids.has(parsed.data.id)
        ) {
          skipped++;
          continue;
        }
        ids.add(parsed.data.id);
        const article = normalizeItem(parsed.data, mapping, pattern);
        if (article) articles.push(article);
        else skipped++;
      }
      cursor = data.nextCursor ?? undefined;
      if (!cursor || cursors.has(cursor)) break;
      cursors.add(cursor);
    }
  } catch {
    return { status: "unavailable" as const };
  }
  const counts = new Map<string, number>();
  for (const a of articles)
    if (a.url) counts.set(a.url, (counts.get(a.url) ?? 0) + 1);
  for (const a of articles) if (a.url && counts.get(a.url) !== 1) a.url = null;
  return {
    status: "ready" as const,
    site,
    collection: mapping.collection,
    articles,
    skipped,
    truncated:
      !!cursor || (total !== undefined && total > articles.length + skipped),
  };
}
