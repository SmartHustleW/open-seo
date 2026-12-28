import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
  Btn,
  GlassDialog,
  Seg,
  ConfirmAction,
} from "@/client/components/optic";
import {
  getCmsTarget,
  createCmsDraft,
} from "@/serverFunctions/articleDelivery";
import {
  defaultMapping,
  draftFields,
  deliveryFile,
  publicationContent,
} from "@/shared/cmsDraft";
import type { PageDraft } from "@/shared/page-brief";
import type { Context, Language } from "./pageBrief";
import { ArticleTracking } from "./ArticleTracking";

type Props = {
  projectId: string;
  storageKey: string;
  ctx: Context;
  draft: PageDraft;
  language: Language;
  text: string;
  reviewed: boolean;
  onBack: () => void;
};
const errors = {
  busy: "A recent draft request is still protected. Check the CMS before trying again.",
  invalid: "Check the title, slug, field mapping and required CMS fields.",
  denied: "Check the CMS token and create permissions.",
  disabled:
    "Destination unavailable or changed. Reopen to check configuration.",
  conflict:
    "Slug already in use. Check the existing article before changing it.",
  unknown: "Creation could not be confirmed. Check the CMS before retrying.",
};
function download(data: ReturnType<typeof deliveryFile>) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  a.download = data.draft.slug + "-emdash.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function ArticleDelivery({
  projectId,
  storageKey,
  ctx,
  draft,
  language,
  text,
  reviewed,
  onBack,
}: Props) {
  const [tab, setTab] = useState("draft");
  const [confirm, setConfirm] = useState(false);
  const [slug, setSlug] = useState(() =>
    ctx.keyword
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-|-$/g, ""),
  );
  const [title, setTitle] = useState(draft.title);
  const [description, setDescription] = useState(draft.meta);
  const destination = useQuery({
    queryKey: ["cms-target", projectId],
    queryFn: () => getCmsTarget({ data: { projectId } }),
    retry: false,
    refetchOnWindowFocus: false,
    gcTime: 0,
  });
  const target = destination.data;
  const em = target?.provider === "emdash";
  const mapping = em ? target.mapping : defaultMapping;
  const provider = em ? "EmDash" : "WordPress";
  const fields = draftFields.safeParse({ text, slug, title, description });
  const content =
    reviewed && fields.success ? publicationContent(fields.data) : null;
  const file = content
    ? deliveryFile(content, mapping, language, ctx.links)
    : null;
  const send = useMutation({
    mutationFn: () => {
      if (!target || !file || !fields.success)
        throw new Error("Draft unavailable");
      return createCmsDraft({
        data: { ...fields.data, ...target, projectId, reviewed: true },
      });
    },
    retry: false,
    gcTime: 0,
    onSettled: () => setConfirm(false),
  });
  const result = send.data;
  const sent = result?.status === "created";
  const busy = send.isPending;
  return (
    <GlassDialog
      title="Article delivery"
      description={ctx.keyword}
      size="wide"
      className="ko-dialog"
      closeButton
      onClose={onBack}
      busy={busy}
      actions={
        <>
          <Btn disabled={busy} onClick={onBack}>
            Back to editor
          </Btn>
          {tab === "draft" && (
            <Btn
              variant="primary"
              disabled={!file || busy}
              onClick={() => file && download(file)}
            >
              Export JSON
            </Btn>
          )}
        </>
      }
    >
      <div className="ko-body cd-fields">
        <Seg
          size="sm"
          label="Delivery view"
          options={[
            { label: "CMS draft", value: "draft" },
            { label: "GSC results", value: "impact" },
          ]}
          value={tab}
          onChange={setTab}
        />
        {tab === "impact" ? (
          <ArticleTracking
            projectId={projectId}
            storageKey={storageKey}
            initial={ctx.url}
          />
        ) : (
          <>
            {!reviewed && (
              <p role="alert">
                Complete Review and confirm your checks in the editor before
                exporting or sending a draft.
              </p>
            )}
            <section>
              <h3>
                {target
                  ? provider + " · " + target.site
                  : "EmDash · Local export"}
              </h3>
              {target ? (
                <p>
                  {em
                    ? "Collection " +
                      mapping.collection +
                      " · " +
                      mapping.title +
                      " + " +
                      mapping.body
                    : "WordPress Posts · Description becomes the excerpt. Set SEO fields in your plugin."}
                </p>
              ) : (
                <p>
                  {destination.isPending
                    ? "Reading configuration…"
                    : "Direct delivery unavailable. A project administrator can configure a CMS on the server."}
                </p>
              )}
              <p>
                Creates a new draft. Existing articles stay unchanged. Check the
                destination, language and metadata before sending. Publish
                manually in the CMS.
              </p>
              {ctx.url && (
                <p>
                  Existing page · {ctx.url} · Review it first to avoid duplicate
                  content.
                </p>
              )}
            </section>
            <label>
              Slug
              <input
                className="o-input"
                disabled={sent}
                value={slug}
                maxLength={150}
                onChange={(e) => setSlug(e.target.value)}
              />
            </label>
            <label>
              SEO title
              <input
                className="o-input"
                disabled={sent}
                maxLength={200}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            <label>
              Meta description
              <textarea
                className="o-input"
                rows={3}
                disabled={sent}
                maxLength={500}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </label>
            {!fields.success && (
              <p role="alert">
                Use a short slug with letters, numbers and internal dashes or
                underscores. Provide a single line for each SEO field without
                angle brackets.
              </p>
            )}
            {reviewed && fields.success && !content && (
              <p role="alert">
                Check the article again. Keep the H1 under 201 characters and
                put source links in the body.
              </p>
            )}
            {content && (
              <p>
                Article title · {content.headline} · {content.rows.length} body
                blocks
              </p>
            )}
            {target && !sent && (
              <div>
                <Btn
                  disabled={
                    !file ||
                    busy ||
                    send.isError ||
                    result?.status === "unknown"
                  }
                  onClick={() => setConfirm(true)}
                >
                  Create {provider} draft
                </Btn>
              </div>
            )}
            {sent && (
              <section role="status">
                <h3>Draft created · {result.id}</h3>
                <p>
                  {result.seoSaved
                    ? "SEO title and description confirmed."
                    : "SEO fields unconfirmed. Check them in the CMS."}{" "}
                  Check the body before publishing.
                </p>
              </section>
            )}
            {send.isError && <p role="alert">{errors.unknown}</p>}
            {result && result.status !== "created" && (
              <p role="alert">{errors[result.status]}</p>
            )}
            <details>
              <summary>Internal link suggestions · {ctx.links.length}</summary>
              {ctx.links.map((l) => (
                <p key={l.anchor}>
                  {l.anchor} → {l.target ?? "Verify destination"}
                </p>
              ))}
            </details>
            <p>
              JSON includes the EmDash request body, Article JSON-LD and link
              suggestions. Structured data and suggested links are separate for
              editorial review.
            </p>
          </>
        )}
      </div>
      {confirm && target && (
        <ConfirmAction
          title={"Create a " + provider + " draft?"}
          confirmLabel="Send draft"
          tone="default"
          pending={busy}
          onClose={() => setConfirm(false)}
          onConfirm={() => send.mutate()}
        >
          Send the reviewed article and metadata to {target.site} as a new draft
          with slug {slug}. Verify this destination and check for an existing
          draft first.
        </ConfirmAction>
      )}
    </GlassDialog>
  );
}
