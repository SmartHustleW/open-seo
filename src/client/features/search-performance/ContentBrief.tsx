import { createContext, useContext, useState } from "react";
import {
  CopyIcon,
  DownloadSimpleIcon,
  NotePencilIcon,
} from "@phosphor-icons/react";
import { toast } from "sonner";
import { Btn, GlassDialog, Seg } from "@/client/components/optic";
import { AddTasksButton } from "./AgentQueue";
import { copyText } from "@/client/lib/clipboard";
import { downloadFile } from "@/client/lib/download";
import {
  buildContentBrief,
  type BriefMap,
  type BriefTarget,
} from "@/shared/editorial/buildContentBrief";

export const BriefContext = createContext<
  (BriefMap & { property: string; pending: boolean }) | null
>(null);

function BriefDialog({
  target,
  map,
  onClose,
}: {
  target: BriefTarget;
  map: BriefMap & { property: string };
  onClose: () => void;
}) {
  const name =
    "topic" in target ? target.topic.entity : target.comparison.topic.name;
  const [language, setLanguage] = useState<"en" | "zh">(
    /\p{Script=Han}/u.test(name) ? "zh" : "en",
  );
  const [choice, setChoice] = useState<string>();
  const brief = buildContentBrief(map, target, language, choice);
  const slug = brief.primary
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .slice(0, 55)
    .replace(/^-|-$/g, "");
  async function copy() {
    try {
      await copyText(brief.markdown);
      toast.success("Markdown copied");
    } catch {
      toast.error(
        "Couldn’t copy the brief. Download the Markdown file instead.",
      );
    }
  }
  return (
    <GlassDialog
      title="Content brief"
      description="Review the evidence and suggested outline before handing the draft to a writer."
      className="sp-brief"
      size="wide"
      closeButton
      onClose={onClose}
      actions={
        <>
          <AddTasksButton
            property={map.property}
            make={() => [brief.task]}
            onAdded={onClose}
          />
          <Btn size="sm" onClick={() => void copy()}>
            <CopyIcon aria-hidden />
            Copy Markdown
          </Btn>
          <Btn
            size="sm"
            variant="primary"
            onClick={() =>
              downloadFile(
                brief.markdown,
                "brief-" + (slug || "topic") + "-" + language + ".md",
                "text/markdown",
              )
            }
          >
            <DownloadSimpleIcon aria-hidden />
            Download .md
          </Btn>
        </>
      }
    >
      <div className="sp-brief-controls">
        <label>
          Primary keyword
          <select
            value={brief.primary}
            onChange={(event) => setChoice(event.target.value)}
          >
            {brief.keywords.map((term) => (
              <option key={term} value={term}>
                {term}
              </option>
            ))}
          </select>
        </label>
        <Seg<"en" | "zh">
          size="sm"
          label="Brief language"
          options={[
            { value: "en", label: "English" },
            { value: "zh", label: "中文" },
          ]}
          value={language}
          onChange={setLanguage}
        />
      </div>
      <article
        key={language + brief.primary}
        className="sp-brief-body"
        lang={language}
        tabIndex={0}
        aria-label={brief.title}
      >
        {brief.sections.map((section, index) => (
          <section key={section.title}>
            <h3>
              <span aria-hidden>{String(index + 1).padStart(2, "0")}</span>
              {section.title}
            </h3>
            <ul>
              {section.lines.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
          </section>
        ))}
      </article>
    </GlassDialog>
  );
}

export function ContentBriefButton({ target }: { target: BriefTarget }) {
  const map = useContext(BriefContext);
  const [open, setOpen] = useState(false);
  if (!map) return null;
  return (
    <>
      <Btn size="sm" disabled={map.pending} onClick={() => setOpen(true)}>
        <NotePencilIcon aria-hidden />
        Content brief
      </Btn>
      {open && (
        <BriefDialog target={target} map={map} onClose={() => setOpen(false)} />
      )}
    </>
  );
}
