import { z } from "zod";
import { safeHttpUrl } from "../safe-url";
import { belongsToProperty } from "../publication";
import type { buildTopicMap } from "./buildTopicMap";
import type { Document } from "./hybridSearch";

export type AuditPage = Parameters<typeof buildTopicMap>[1][number] & {
  canonicalUrl?: string | null;
  headerCanonicalUrl?: string | null;
};
export type Snapshot = {
  url: string;
  body: string;
  fingerprint: string;
  changed: boolean | null;
  partialLinks: boolean;
  partialSchema: boolean;
  truncated: boolean;
  items: { kind: string; label: string; target: string | null }[];
};
export type Source = Document & {
  links?: Set<string>;
  schemaTypes?: string[];
  snapshot?: Snapshot;
  manualText?: boolean;
  partialLinks?: boolean;
};
export function cleanPage(value: string | null | undefined, property: string) {
  if (!value || !safeHttpUrl(value)) return null;
  const url = new URL(value);
  url.hash = "";
  if (url.search || !belongsToProperty(url.href, property)) return null;
  return url.href;
}
function target(value: string, base: string) {
  try {
    const url = new URL(value, base);
    url.hash = "";
    return safeHttpUrl(url.href);
  } catch {
    return null;
  }
}

export function eligiblePages(pages: AuditPage[], property: string) {
  const accepted = new Map<string, AuditPage>();
  for (const page of pages) {
    const url = cleanPage(page.url, property);
    if (
      !url ||
      page.statusCode !== 200 ||
      page.fetchClass !== "ok" ||
      !page.isIndexable
    )
      continue;
    if (
      [page.canonicalUrl, page.headerCanonicalUrl].some(
        (c) => c && target(c, url) !== url,
      )
    )
      continue;
    accepted.set(url, page);
  }
  return accepted;
}

const imports = z
  .array(
    z
      .strictObject({
        url: z.string().max(4096),
        schemaTypes: z
          .array(z.string().regex(/^[A-Za-z][A-Za-z0-9]{0,63}$/))
          .max(32)
          .optional(),
        text: z.string().trim().min(1).max(20000).optional(),
        links: z.array(z.string().trim().min(1).max(4096)).max(500).optional(),
      })
      .refine((row) => row.text !== undefined || row.links !== undefined),
  )
  .min(1)
  .max(2000);

export function parseSources(
  raw: string,
  accepted: Map<string, AuditPage>,
  property: string,
) {
  const rows = imports.parse(JSON.parse(raw));
  const extra = new Map<
    string,
    { text?: string; links?: Set<string>; schemaTypes?: string[] }
  >();
  for (const row of rows) {
    const key = cleanPage(row.url, property);
    if (!key || !accepted.has(key) || extra.has(key))
      throw new Error(
        "Every source needs a unique, eligible URL from this audit.",
      );
    const links = row.links?.map((link) => {
      const url = target(link, key);
      if (!url) throw new Error("Check the imported link URLs.");
      return url;
    });
    extra.set(key, {
      text: row.text,
      schemaTypes: row.schemaTypes,
      links: links ? new Set(links) : undefined,
    });
  }
  return extra;
}

export function sources(
  accepted: Map<string, AuditPage>,
  extra: ReturnType<typeof parseSources>,
  snapshots: Snapshot[] = [],
) {
  const saved = new Map(snapshots.map((row) => [row.url, row]));
  const docs = new Map<string, Source>();
  for (const [url, page] of accepted) {
    const imported = extra.get(url);
    const title = page.title?.trim().slice(0, 500) ?? "";
    const description = page.metaDescription?.trim().slice(0, 1200) ?? "";
    const snapshot = saved.get(url);
    const capturedLinks = snapshot?.items.flatMap((i) =>
      i.kind === "link" && i.target ? [i.target] : [],
    );
    const capturedTypes = snapshot?.items
      .filter((i) => i.kind === "schema")
      .map((i) => i.label);
    const passages =
      (imported?.text ?? snapshot?.body)
        ?.split(/\n+/u)
        .flatMap((s) => s.trim().match(/.{1,400}/gu) ?? []) ?? [];
    if (!title && !description && !passages.length) continue;
    docs.set(url, {
      url,
      title,
      description,
      passages,
      links:
        imported?.links ?? (capturedLinks ? new Set(capturedLinks) : undefined),
      partialLinks: !imported?.links && snapshot?.partialLinks,
      schemaTypes:
        imported?.schemaTypes ??
        (snapshot?.partialSchema && !capturedTypes?.length
          ? undefined
          : capturedTypes),
      snapshot,
      manualText: !!imported?.text,
      revision: !imported?.text ? snapshot?.fingerprint : undefined,
    });
  }
  return docs;
}
