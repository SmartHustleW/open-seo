import { useState, type Dispatch, type SetStateAction } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  Btn,
  GlassDialog,
  Seg,
  ConfirmAction,
} from "@/client/components/optic";
import { generatePageBrief } from "@/serverFunctions/pageBrief";
import { getSerpAnalysis } from "@/serverFunctions/keywords";
import type { PageDraft } from "@/shared/page-brief";
import type { Snapshot } from "./scoring";
import {
  briefContext,
  localDraft,
  compareSnippets,
  type Language,
} from "./pageBrief";
import { handoff } from "./briefHandoff";

import { ArticleEditor } from "./ArticleEditor";

type Entry = {
  articles?: Partial<Record<Language, string>>;
  drafts?: Record<string, PageDraft>;
  results?: Parameters<typeof compareSnippets>[0];
  excerpt?: string;
  language?: Language;
};
export type BriefCache = Map<number, Entry>;
type Props = {
  projectId: string;
  id: number;
  plan: Parameters<typeof briefContext>[0];
  snapshot: Snapshot;
  cache: BriefCache;
  setCache: Dispatch<SetStateAction<BriefCache>>;
  onBack: () => void;
};

function download(markdown: string, id: number, language: Language) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([markdown], { type: "text/markdown;charset=utf-8" }),
  );
  link.download = "brief-" + (id + 1) + "-" + language + ".md";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function PageBriefDialog({
  plan,
  id,
  projectId,
  snapshot,
  cache,
  setCache,
  onBack,
}: Props) {
  const ctx = briefContext(plan, id);
  const entry = cache.get(id) ?? {};
  const { market } = snapshot;
  const language =
    entry.language ?? (market.languageCode.startsWith("zh") ? "zh" : "en");
  const key = plan.method + "-" + language;
  const stored = entry.drafts?.[key];
  const [editing, setEditing] = useState(false);
  const [useAI, setUseAI] = useState(true);
  const [confirm, setConfirm] = useState<"ai" | "serp" | null>(null);
  function update(changes: Entry) {
    setCache((prev) => new Map(prev).set(id, { ...prev.get(id), ...changes }));
  }
  const related = ctx.related.slice(0, 10);
  const adjacent = ctx.links.slice(0, 8).map((link) => link.anchor);
  const eligible = [ctx.keyword, ...related, ...adjacent].every(
    (k) => k.length <= 256,
  );
  const ai = useMutation({
    mutationFn: () =>
      generatePageBrief({
        data: {
          projectId,
          language,
          keyword: ctx.keyword,
          intent: ctx.intent,
          role: ctx.role,
          related,
          adjacent,
        },
      }),
    onSuccess: (draft) => {
      update({ drafts: { ...entry.drafts, [key]: draft } });
      setUseAI(true);
    },
    onSettled: () => setConfirm(null),
    retry: false,
    gcTime: 0,
  });
  const serp = useMutation({
    mutationFn: () =>
      getSerpAnalysis({
        data: {
          projectId,
          keyword: ctx.keyword,
          locationCode: market.locationCode,
          languageCode: market.languageCode,
          depth: 10,
        },
      }),
    onSuccess: (result) => update({ results: result.items.slice(0, 10) }),
    onSettled: () => setConfirm(null),
    retry: false,
    gcTime: 0,
  });
  const busy = ai.isPending || serp.isPending;
  const draft = useAI && stored ? stored : localDraft(ctx, language);
  const comparison = entry.results
    ? compareSnippets(
        entry.results,
        snapshot.domain,
        ctx.url,
        entry.excerpt ?? "",
      )
    : undefined;
  const file = handoff({
    ctx,
    draft,
    language,
    source: useAI && stored ? "AI" : "Local",
    snapshot,
    comparison,
  });
  if (editing)
    return (
      <ArticleEditor
        projectId={projectId}
        snapshot={snapshot}
        ctx={ctx}
        draft={draft}
        language={language}
        session={entry.articles?.[language]}
        onBack={(text) => {
          update({ articles: { ...entry.articles, [language]: text } });
          setEditing(false);
        }}
      />
    );
  const isAI = confirm === "ai";
  return (
    <GlassDialog
      title="Content brief"
      description={file.note}
      size="wide"
      className="ko-dialog"
      closeButton
      onClose={onBack}
      busy={busy}
      actions={
        <>
          <Btn disabled={busy} onClick={onBack}>
            Back to map
          </Btn>
          <Btn
            variant="primary"
            disabled={busy}
            onClick={() => download(file.markdown, id, language)}
          >
            Download Markdown
          </Btn>
        </>
      }
    >
      <div className="ko-body pb-body">
        <h2>{ctx.keyword}</h2>
        <div className="ko-source">
          <Seg
            label="Brief language"
            size="sm"
            options={[
              { value: "en", label: "English" },
              { value: "zh", label: "中文" },
            ]}
            value={language}
            onChange={(v) => {
              update({ language: v === "zh" ? "zh" : "en" });
              setUseAI(true);
              ai.reset();
            }}
          />
          <div className="ko-actions">
            <Btn size="sm" onClick={() => setEditing(true)}>
              Article editor
            </Btn>
            {stored ? (
              <Seg
                label="Draft"
                size="sm"
                options={[
                  { value: "local", label: "Local" },
                  { value: "ai", label: "AI" },
                ]}
                value={useAI ? "ai" : "local"}
                onChange={(v) => setUseAI(v === "ai")}
              />
            ) : (
              <Btn
                disabled={!eligible}
                size="sm"
                onClick={() => setConfirm("ai")}
              >
                Draft with AI
              </Btn>
            )}
            {!comparison && (
              <Btn size="sm" onClick={() => setConfirm("serp")}>
                Compare SERP
              </Btn>
            )}
          </div>
        </div>
        {!eligible && <p>AI drafts require queries of up to 256 characters.</p>}
        {ai.isError && (
          <p role="alert">
            AI draft unavailable. Check model access and credits. Your local
            draft is ready.
          </p>
        )}
        {serp.isError && (
          <p role="alert">
            Search results unavailable. Check provider access and credits.
          </p>
        )}
        {comparison && (
          <label className="pb-compare">
            Your page excerpt (optional)
            <textarea
              className="o-input"
              rows={3}
              maxLength={10000}
              value={entry.excerpt ?? ""}
              onChange={(e) => update({ excerpt: e.target.value })}
              placeholder="Paste a relevant section to compare repeated topics."
            />
            <span>
              Compared locally with {comparison.hosts} search result hosts. Only
              coverage checks appear in the download.
            </span>
          </label>
        )}
        <article lang={language}>
          {file.groups.map((group) => (
            <section key={group.heading}>
              <h3>{group.heading}</h3>
              {group.lines.map((line, index) => (
                <div
                  className={/^H[12] · /.test(line) ? "pb-key" : undefined}
                  key={index}
                >
                  {group.check ? "☐ " : ""}
                  {line}
                </div>
              ))}
            </section>
          ))}
        </article>
        <p>
          Download before leaving the topical map. Drafts and excerpts stay in
          this map session.
        </p>
      </div>
      {confirm && (
        <ConfirmAction
          title={isAI ? "Draft with AI?" : "Compare search results?"}
          tone="default"
          confirmLabel={isAI ? "Run paid draft" : "Load results"}
          pending={busy}
          onClose={() => setConfirm(null)}
          onConfirm={() => (isAI ? ai.mutate() : serp.mutate())}
        >
          {isAI
            ? "Send the focus keyword, related and adjacent queries, page role, intent, language and market to the configured model. Usage charges may apply. Your excerpt and search results stay out of the request."
            : "Look up the first 10 results for this keyword and market with DataForSEO. A new lookup may cost credits. Compare titles and snippets locally."}
        </ConfirmAction>
      )}
    </GlassDialog>
  );
}
