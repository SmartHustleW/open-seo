import { useState, useMemo } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  Btn,
  GlassDialog,
  Seg,
  ConfirmAction,
} from "@/client/components/optic";
import { generateArticle } from "@/serverFunctions/article";
import { articleRequest } from "@/shared/article";
import type { PageDraft } from "@/shared/page-brief";
import type { Context, Language } from "./pageBrief";
import type { DraftScope } from "./articleHistory";
import {
  articleLimit,
  articleMarkdown,
  composeArticle,
  reviewArticle,
} from "@/shared/articleReview";
import { articleKey, loadHistory, changeHistory } from "./articleHistory";
import { ArticleDelivery } from "./ArticleDelivery";
import { ArticleChecks } from "./ArticleChecks";

type Props = {
  projectId: string;
  snapshot: DraftScope;
  ctx: Context;
  draft: PageDraft;
  language: Language;
  session?: string;
  onBack: (text: string) => void;
};
function download(text: string, approved: boolean, language: Language) {
  const a = document.createElement("a");
  a.download = (approved ? "reviewed" : "draft") + "-" + language + ".md";
  a.href = URL.createObjectURL(
    new Blob([articleMarkdown(text)], { type: "text/markdown;charset=utf-8" }),
  );
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function ArticleEditor({
  projectId,
  snapshot,
  ctx,
  draft,
  language,
  session,
  onBack,
}: Props) {
  const key = articleKey(projectId, snapshot, ctx, language);
  const [history, setHistory] = useState(() => loadHistory(key));
  const [text, setText] = useState(
    () => session ?? history?.[0]?.text ?? composeArticle(draft, language),
  );
  const [reference, setReference] = useState("");
  const [delivery, setDelivery] = useState(false);
  const [tab, setTab] = useState("write");
  const [message, setMessage] = useState("");
  const [approved, setApproved] = useState(false);
  const [confirm, setConfirm] = useState<"ai" | "clear" | null>(null);
  const [proposal, setProposal] = useState<string | null>(null);
  const [undo, setUndo] = useState<string | null>(null);
  const { h1, goal, outline, entities, questions } = draft;
  const request = articleRequest.safeParse({
    projectId,
    language,
    keyword: ctx.keyword,
    role: ctx.role,
    intent: ctx.intent,
    brief: { h1, goal, outline, entities, questions },
  });
  const result = useMemo(
    () =>
      reviewArticle(
        text,
        [ctx.keyword, ...entities, ...ctx.related],
        reference,
      ),
    [text, ctx, entities, reference],
  );
  const reviewed = approved && result.ready;
  const ai = useMutation({
    mutationFn: () => {
      if (!request.success) throw new Error("Invalid brief");
      return generateArticle({ data: request.data });
    },
    onSuccess: (response) => {
      setProposal(composeArticle(draft, language, response));
      setTab("write");
    },
    onSettled: () => setConfirm(null),
    retry: false,
    gcTime: 0,
  });
  function edit(value: string) {
    setText(value);
    setApproved(false);
    setMessage("");
  }
  function replace(value: string) {
    setUndo(text);
    edit(value);
    setProposal(null);
    setTab("write");
  }
  function save(clear = false) {
    if (!history) return;
    try {
      setHistory(changeHistory(key, history, clear ? null : text));
      setMessage(
        clear
          ? "Saved versions cleared. Your current text is still open."
          : "Version saved in this browser.",
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to save.");
    }
  }
  if (delivery)
    return (
      <ArticleDelivery
        text={text}
        storageKey={key}
        ctx={ctx}
        draft={draft}
        reviewed={reviewed}
        language={language}
        projectId={projectId}
        onBack={() => setDelivery(false)}
      />
    );
  const busy = ai.isPending;
  const saved = history?.[0]?.text === text;
  return (
    <GlassDialog
      title="Article editor"
      description={
        ctx.keyword +
        " · " +
        (language === "zh" ? "中文" : "English") +
        " · " +
        (reviewed ? "Reviewed" : saved ? "Saved locally" : "Working draft")
      }
      size="wide"
      closeButton
      busy={busy}
      className="ko-dialog"
      onClose={() => onBack(text)}
      actions={
        <>
          <Btn disabled={busy} onClick={() => onBack(text)}>
            Back to brief
          </Btn>
          <Btn
            disabled={busy || !text.trim()}
            variant="primary"
            onClick={() => download(text, reviewed, language)}
          >
            {reviewed ? "Export reviewed" : "Download draft"}
          </Btn>
        </>
      }
    >
      <div className="ko-body aw">
        <div className="tm-bar">
          <Seg
            label="Article workspace"
            size="sm"
            options={[
              { label: "Write", value: "write" },
              { label: "Review", value: "review" },
              { label: "Versions", value: "versions" },
            ]}
            value={tab}
            onChange={setTab}
          />
          <div className="ko-actions">
            <Btn size="sm" onClick={() => setDelivery(true)}>
              Delivery
            </Btn>
            <Btn
              size="sm"
              disabled={
                !history || saved || !text.trim() || text.length > articleLimit
              }
              onClick={() => save()}
            >
              Save version
            </Btn>
            <Btn
              size="sm"
              disabled={!request.success || proposal !== null}
              onClick={() => setConfirm("ai")}
            >
              Write with AI
            </Btn>
          </div>
        </div>
        {message && <p role="status">{message}</p>}
        {history === null && (
          <p role="alert">
            Local history unavailable. Download a copy to keep your work.
          </p>
        )}
        {!request.success && (
          <p>This brief exceeds AI limits. You can still edit locally.</p>
        )}
        {ai.isError && (
          <p role="alert">
            Article generation failed. Check model access and usage credits. The
            editor kept your text.
          </p>
        )}
        <ArticleCounts result={result} />
        {tab === "write" && (
          <>
            {proposal !== null ? (
              <section className="aw-suggestion">
                <h3>Proposed replacement</h3>
                <textarea
                  readOnly
                  aria-label="AI proposal"
                  className="o-input"
                  rows={7}
                  value={proposal}
                />
                <div className="ko-actions">
                  <Btn size="sm" onClick={() => replace(proposal)}>
                    Use proposal
                  </Btn>
                  <Btn size="sm" onClick={() => setProposal(null)}>
                    Discard proposal
                  </Btn>
                </div>
              </section>
            ) : null}
            <div className="tm-bar">
              <strong>Article · {text.length.toLocaleString()} / 40,000</strong>
              {undo !== null && (
                <Btn size="sm" onClick={() => replace(undo)}>
                  Swap previous text
                </Btn>
              )}
            </div>
            <textarea
              className="o-input aw-editor"
              lang={language}
              aria-label="Article text"
              rows={15}
              value={text}
              maxLength={articleLimit}
              onChange={(e) => edit(e.target.value)}
            />
            <p>
              Use #, ## and ### for headings. Each line is a paragraph. Cite
              claims inline with {"<https://example.org/source>"}. Review before
              exporting.
            </p>
            <details>
              <summary>Brief and internal links</summary>
              <p>{goal}</p>
              {questions.map((question, i) => (
                <p key={i}>{question}</p>
              ))}
              {ctx.links.map((link) => (
                <p key={link.anchor}>
                  {link.anchor} → {link.target ?? "Check destination"}
                </p>
              ))}
            </details>
          </>
        )}
        {tab === "review" && (
          <ArticleChecks
            result={result}
            reference={reference}
            compare={(value) => {
              setReference(value);
              setApproved(false);
            }}
            approved={reviewed}
            approve={setApproved}
          />
        )}
        {tab === "versions" && (
          <>
            <h3>Saved in this browser</h3>
            <p>
              Keep up to five versions for this account, project, market, page
              and language. Restoring replaces your working text. Review it
              again before handoff.
            </p>
            {!history?.length && <p>No saved versions here.</p>}
            {history?.map((item, i) => (
              <div className="ko-source" key={item.saved}>
                <div>
                  <strong>{new Date(item.saved).toLocaleString()}</strong>
                  <p>
                    {item.text.slice(0, 72)} · {item.text.length} characters
                  </p>
                </div>
                <Btn
                  size="sm"
                  disabled={item.text === text}
                  onClick={() => replace(item.text)}
                >
                  Restore version {history.length - i}
                </Btn>
              </div>
            ))}
            {!!history?.length && (
              <div>
                <Btn size="sm" onClick={() => setConfirm("clear")}>
                  Clear saved versions
                </Btn>
              </div>
            )}
          </>
        )}
        <p>
          Save or download before leaving the map. Saved text stays in this
          browser, including after sign-out. Review status resets on changes or
          exit. Nothing is published.
        </p>
      </div>
      {confirm && (
        <ConfirmAction
          title={
            confirm === "ai" ? "Generate an article?" : "Clear saved versions?"
          }
          tone={confirm === "ai" ? "default" : "danger"}
          confirmLabel={
            confirm === "ai" ? "Run paid generation" : "Clear history"
          }
          pending={busy}
          onClose={() => setConfirm(null)}
          onConfirm={() => {
            if (confirm === "ai") ai.mutate();
            else {
              save(true);
              setConfirm(null);
            }
          }}
        >
          {confirm === "ai"
            ? "Send the keyword, role, intent, language, market and selected brief fields to the configured model. Your article, comparison text and search results stay out of the request. Usage charges may apply. You can preview before replacing your text."
            : "Permanently remove saved versions for this page and language in this browser. The current text stays open."}
        </ConfirmAction>
      )}
    </GlassDialog>
  );
}

function ArticleCounts({
  result,
}: {
  result: ReturnType<typeof reviewArticle>;
}) {
  return (
    <div className="tm-counts">
      {[
        [result.score === null ? "—" : result.score + "%", "Term coverage"],
        [result.pending.length, "Placeholders"],
        [result.claims.filter((c) => !c.urls.length).length, "Need sources"],
        [result.duplicates.length, "Repeats"],
      ].map(([value, label]) => (
        <div key={label}>
          <strong>{value}</strong>
          {label}
        </div>
      ))}
    </div>
  );
}
