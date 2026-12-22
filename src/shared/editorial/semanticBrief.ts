import type { Analysis } from "./semanticAnalysis";

// Include conclusions and URLs in a writer handoff, never imported body text.
export function reviewNotes(report: Analysis, zh: boolean) {
  const t = (en: string, cn: string) => (zh ? cn : en);
  const score = report.coverage === null ? "—" : report.coverage + "%";
  return [
    t("Demand with matching text", "匹配到文本的需求") +
      " · " +
      score +
      " (" +
      report.covered +
      "/" +
      report.inspected +
      ") · " +
      t("Total sampled impressions ", "样本总展示量 ") +
      report.total,
    t(
      "Text matches need editorial review. Compare the intent of competing pages before merging anything.",
      "文本匹配仍需人工核查。合并页面前先比较潜在竞争页的搜索意图。",
    ),
    ...report.findings.map((row) => {
      const label = {
        "On page": t("Ranking page matches", "排名页匹配"),
        Elsewhere: t("Match elsewhere", "其他页面匹配"),
        Unverified: t("Check the audit", "核查审计记录"),
        "Possible gap": t(
          "Read the page for a missing answer",
          "阅读正文并核查答案缺口",
        ),
      }[row.status];
      return [
        row.query,
        label,
        row.signal?.url,
        row.changed === true &&
          t(
            "Audit sample changed. Verify the current page.",
            "审计样本有变化，请核实当前页面。",
          ),
        row.truncated &&
          t(
            "Partial text. Check the full page.",
            "正文样本不完整，请核对全页。",
          ),
        row.signal?.source === "Audit passage" &&
          t(
            "Audit passage matched. Check completeness.",
            "已匹配审计正文，请核查答案是否完整。",
          ),
        row.signal?.source === "Passage" &&
          t(
            "Imported passage matched. Check completeness.",
            "已匹配导入的正文片段，需核实答案是否完整。",
          ),
        row.competing &&
          t("Also ranks", "同时排名") +
            " · " +
            row.competing.url +
            " (" +
            row.competing.position.toFixed(1) +
            ")",
      ]
        .filter(Boolean)
        .join(" · ");
    }),
  ];
}
