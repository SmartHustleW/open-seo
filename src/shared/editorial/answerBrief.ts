import type { AnswerReport, Candidate } from "./answerResearch";

export function checks(hit: Candidate, zh: boolean) {
  const t = (en: string, cn: string) => (zh ? cn : en);
  const markers =
    [
      hit.reference && t("URL", "网址"),
      hit.year && t("Year", "年份"),
      hit.quantity && t("Quantity", "带单位的数值"),
      hit.method && t("Method or example", "方法或示例"),
    ]
      .filter(Boolean)
      .join(" · ") || t("No markers detected", "未检测到证据线索");
  const similarity =
    hit.overlap === null
      ? t("No wording comparison", "暂无可比较的措辞")
      : hit.overlap + t("% wording overlap", "% 措辞重叠");
  const action =
    hit.overlap !== null && hit.overlap >= 70
      ? t(
          "Compare repeated wording. Add a distinct test or a counterexample.",
          "对照重复表述，补充不同的实测或反例。",
        )
      : !hit.reference
        ? t(
            "Place a primary source beside the claim.",
            "在论断旁标出一手来源。",
          )
        : !hit.year
          ? t("Check when the source was updated.", "核查来源的更新日期。")
          : !hit.method
            ? t(
                "Add a reproducible example and its limits.",
                "补充可复现的示例和适用限制。",
              )
            : t(
                "Verify the claim against the source and check exceptions.",
                "核对原始来源和例外情况。",
              );
  const markup = {
    SoftwareApplication: t(
      "SoftwareApplication · Check the platform and visible offer.",
      "SoftwareApplication · 核对平台和页面显示的报价。",
    ),
    Article: t(
      "Article · Check the headline, byline and visible dates.",
      "Article · 核对标题、署名与页面显示的日期。",
    ),
    Product: t(
      "Product · Check the product name, price, currency and availability.",
      "Product · 核对品名、价格、币种与库存状态。",
    ),
    Unknown: t(
      "Markup unknown. Inspect the rendered page.",
      "未提供标记信息，检查渲染后的页面。",
    ),
    "None reported": t(
      "No markup reported. Consider a supported type only if it fits the page.",
      "未报告标记，仅在适用时考虑与页面内容相符的类型。",
    ),
    Other: t(
      "Compare reported markup with visible facts.",
      "对照页面可见事实检查已有标记。",
    ),
  }[hit.schema];
  return { markers, similarity, action, markup };
}

// The brief and JSON reference the local segment number without copying text.
export function answerNotes(report: AnswerReport, zh: boolean) {
  const t = (en: string, cn: string) => (zh ? cn : en);
  return [
    t(
      "Research leads only. Read the original pages before citing. Suggested queries have no measured demand here.",
      "仅供研究，引用前需核对原文。建议查询没有实测需求数据。",
    ),
    t("Imported passages reviewed", "已核查的导入段落") +
      " · " +
      report.passages +
      "/" +
      report.totalPassages,
    ...report.questions.map((q) => {
      const source =
        q.impressions === null ? t("Suggested", "建议查询") : "GSC";
      const top = q.candidates[0];
      const title = source + " · " + q.query + " · ";
      if (!top)
        return (
          title +
          (report.passages
            ? t(
                "No matching passage in sample. Check the full text.",
                "样本中未匹配到段落，请检查完整正文。",
              )
            : t("Import text to check.", "待导入正文核查。"))
        );
      const review = checks(top, zh);
      return (
        title +
        [
          top.url,
          t("Passage ", "段落 ") + top.number,
          review.markers,
          review.similarity,
          ...(top.closest
            ? [top.closest.url, t("Passage ", "段落 ") + top.closest.number]
            : []),
          review.action,
          review.markup,
        ].join(" · ")
      );
    }),
  ];
}
