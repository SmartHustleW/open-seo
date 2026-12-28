import { and, asc, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  auditDocuments,
  auditDocumentItems,
  auditPages,
  audits,
} from "@/db/schema";
import type { BatchExecutor, BatchStatement } from "@/db/runBatch";
import type { CrawledPageResult } from "@/server/lib/audit/types";
import { AuditStatus } from "@/shared/audit-status";
import { AppError } from "@/server/lib/errors";
import { safeHostname } from "@/shared/safe-url";

// The page and its sample must change together on a workflow retry, including
// a retry that now returns a redirect, noindex, or an empty shell.
export function documentWrites(tx: BatchExecutor, page: CrawledPageResult) {
  const pageId = page.id;
  const writes: BatchStatement[] = [
    tx.delete(auditDocuments).where(eq(auditDocuments.pageId, pageId)),
  ];
  if (!page.document) return writes;
  const { items, ...data } = page.document;
  writes.push(tx.insert(auditDocuments).values({ pageId, ...data }));
  const rows = items.map((item, ordinal) => ({ ...item, pageId, ordinal }));
  for (let i = 0; i < rows.length; i += 18)
    writes.push(tx.insert(auditDocumentItems).values(rows.slice(i, i + 18)));
  return writes;
}

export async function latestForHosts(
  projectId: string,
  hosts: Set<string | null>,
) {
  const runs = await db
    .select({
      id: audits.id,
      startUrl: audits.startUrl,
      startedAt: audits.startedAt,
    })
    .from(audits)
    .where(
      and(
        eq(audits.projectId, projectId),
        eq(audits.status, AuditStatus.Completed),
      ),
    )
    .orderBy(desc(audits.startedAt))
    .limit(30);
  return runs.find((run) => hosts.has(safeHostname(run.startUrl)));
}

export async function readDocuments(
  projectId: string,
  auditId: string,
  focus: string[],
) {
  const [run] = await db
    .select({ startedAt: audits.startedAt, startUrl: audits.startUrl })
    .from(audits)
    .where(
      and(
        eq(audits.id, auditId),
        eq(audits.projectId, projectId),
        eq(audits.status, AuditStatus.Completed),
      ),
    );
  if (!run) throw new AppError("NOT_FOUND");
  const [prior] = await db
    .select({ id: audits.id, startedAt: audits.startedAt })
    .from(audits)
    .where(
      and(
        eq(audits.projectId, projectId),
        eq(audits.startUrl, run.startUrl),
        eq(audits.status, AuditStatus.Completed),
        lt(audits.startedAt, run.startedAt),
      ),
    )
    .orderBy(desc(audits.startedAt))
    .limit(1);
  const first = sql`case when ${inArray(auditPages.url, focus.slice(0, 40))} then 0 else 1 end`;
  const sample = await db
    .select({
      url: auditPages.url,
      doc: auditDocuments,
      title: auditPages.title,
      metaDescription: auditPages.metaDescription,
      statusCode: auditPages.statusCode,
      isIndexable: auditPages.isIndexable,
      fetchClass: auditPages.fetchClass,
      canonicalUrl: auditPages.canonicalUrl,
      headerCanonicalUrl: auditPages.headerCanonicalUrl,
    })
    .from(auditDocuments)
    .innerJoin(auditPages, eq(auditPages.id, auditDocuments.pageId))
    .where(eq(auditPages.auditId, auditId))
    .orderBy(first, asc(auditPages.url))
    .limit(41);
  const selected = sample.slice(0, 40);
  if (!selected.length) return { rows: [], previous: null, limited: false };
  const previous = prior
    ? await db
        .select({
          url: auditPages.url,
          fingerprint: auditDocuments.fingerprint,
        })
        .from(auditDocuments)
        .innerJoin(auditPages, eq(auditPages.id, auditDocuments.pageId))
        .where(
          and(
            eq(auditPages.auditId, prior.id),
            inArray(
              auditPages.url,
              selected.map((x) => x.url),
            ),
          ),
        )
    : [];
  const hashes = new Map(previous.map((r) => [r.url, r.fingerprint]));
  const items = await db
    .select()
    .from(auditDocumentItems)
    .where(
      inArray(
        auditDocumentItems.pageId,
        selected.map((p) => p.doc.pageId),
      ),
    )
    .orderBy(asc(auditDocumentItems.ordinal));
  const grouped = new Map<
    string,
    { kind: string; label: string; target: string | null }[]
  >();
  for (const { pageId, kind, label, target } of items) {
    const list = grouped.get(pageId) ?? [];
    list.push({ kind, label, target });
    grouped.set(pageId, list);
  }
  const rows = selected.map(({ url, doc, ...metadata }) => ({
    ...metadata,
    url,
    body: doc.body,
    fingerprint: doc.fingerprint,
    truncated: doc.truncated,
    partialLinks: doc.partialLinks,
    partialSchema: doc.partialSchema,
    items: grouped.get(doc.pageId) ?? [],
    changed: hashes.has(url) ? hashes.get(url) !== doc.fingerprint : null,
  }));
  return {
    rows,
    previous: prior?.startedAt ?? null,
    limited: sample.length > 40,
  };
}
