import { useQuery } from "@tanstack/react-query";
import { getAuditDocuments } from "@/serverFunctions/audit";
import type { semanticCorpus } from "@/shared/editorial/semanticAnalysis";
import type { Snapshot } from "@/shared/editorial/semanticSource";
import { PageLink } from "./SearchPerformanceColumns";

export function useDocuments(
  projectId: string,
  auditId: string | undefined,
  focus: string[],
) {
  const selected = [...new Set(focus)]
    .filter((url) => url.length <= 4096)
    .slice(0, 40);
  return useQuery({
    queryKey: ["topic-documents", projectId, auditId, selected],
    enabled: !!auditId,
    queryFn: () =>
      getAuditDocuments({
        data: { projectId, auditId: auditId ?? "", focus: selected },
      }),
    staleTime: 60000,
    gcTime: 60000,
  });
}

function PageSample({ sample }: { sample: Snapshot }) {
  const headings = sample.items.filter((item) => /^H[1-6]$/.test(item.kind));
  const links = sample.items.filter((item) => item.kind === "link");
  const types = sample.items.filter((item) => item.kind === "schema");
  const status =
    sample.changed === null
      ? "No baseline"
      : sample.changed
        ? "Changed"
        : "Unchanged";
  return (
    <div className="sp-sem-finding">
      <div className="sp-sem-head">
        <PageLink url={sample.url} />
        <span>
          {status} · {sample.fingerprint.slice(0, 10)}
        </span>
      </div>
      <p>
        {sample.body.length} characters
        {sample.truncated ? " · Partial sample" : ""} · JSON-LD ·{" "}
        {types.map((t) => t.label).join(", ") ||
          (sample.partialSchema ? "Unknown" : "None found")}
        {sample.partialSchema && " · Partial scan"}
      </p>
      <details>
        <summary>
          {headings.length} {headings.length === 1 ? "heading" : "headings"} ·{" "}
          {links.length}{" "}
          {links.length === 1 ? "internal link" : "internal links"}
          {sample.partialLinks ? " · Partial list" : ""}
        </summary>
        {headings.map((item, i) => (
          <p key={i}>
            <b>{item.kind}</b> · {item.label}
          </p>
        ))}
        {links.map(
          (item) =>
            item.target && (
              <p key={item.target}>
                <PageLink url={item.target} /> ·{" "}
                {item.label || "No anchor text"}
              </p>
            ),
        )}
      </details>
      {sample.body && (
        <details>
          <summary>View sampled text</summary>
          {sample.body.split("\n").map((line, i) => (
            <p key={i}>{line}</p>
          ))}
        </details>
      )}
    </div>
  );
}

export function AuditEvidence({
  query,
  corpus,
}: {
  query: ReturnType<typeof useDocuments>;
  corpus: ReturnType<typeof semanticCorpus>;
}) {
  if (query.isLoading) return <p role="status">Loading audit samples…</p>;
  if (query.isError)
    return (
      <p role="alert">
        Could not load audit text. Metadata and manual imports remain available.{" "}
        <button type="button" onClick={() => void query.refetch()}>
          Retry
        </button>
      </p>
    );
  if (!query.data) return null;
  const rows = Array.from(corpus.docs.values()).flatMap((doc) =>
    doc.snapshot ? [doc.snapshot] : [],
  );
  if (!rows.length)
    return (
      <p>
        No saved text for this origin. Run a new site audit or import page text.
      </p>
    );
  const changed = rows.filter((row) => row.changed === true).length;
  return (
    <details className="sp-sem-help sp-audit-evidence">
      <summary>
        Audit samples · {rows.length} {rows.length === 1 ? "page" : "pages"} ·{" "}
        {changed} changed
        {query.data.limited ? " · First 40 only" : ""}
      </summary>
      <p>
        Compared with{" "}
        {query.data.previous?.slice(0, 10) ?? "no earlier matching audit"}.
        Fingerprints cover saved text, headings, links and schema types.
        Imported fields override this sample until cleared.
      </p>
      {rows.map((row) => (
        <PageSample key={row.url} sample={row} />
      ))}
    </details>
  );
}
