import type { PageDraft } from "@/shared/page-brief";
import { actions } from "@/shared/keyword-opportunities";
import type { Context, Language, Comparison } from "./pageBrief";
import type { Snapshot } from "./scoring";

const names: Record<string, string> = {
  Pricing: "费用",
  Comparison: "对比",
  Download: "下载",
  "Account access": "账号访问",
  Purchase: "购买",
  Instructions: "操作方法",
  Definition: "定义",
};
const esc = (text: string) =>
  text
    .replace(/[\p{Cc}\p{Cf}\s]+/gu, " ")
    .trim()
    .replace(/[\\`*_[\]<>~|&!#]/g, "\\$&");

export function handoff({
  ctx,
  draft,
  language,
  source,
  snapshot,
  comparison,
}: {
  ctx: Context;
  draft: PageDraft;
  language: Language;
  source: "AI" | "Local";
  snapshot: Pick<Snapshot, "asOf" | "market">;
  comparison?: Comparison;
}) {
  const t = (en: string, zh: string) => (language === "zh" ? zh : en);
  const groups: { heading: string; lines: string[]; check?: boolean }[] = [];
  function add(heading: string, lines: string[], check = false) {
    groups.push({ heading, lines, check });
  }
  const role =
    ctx.role === "pillar"
      ? t("Pillar", "核心页")
      : t("Supporting page", "支撑页");
  const task = {
    create: "先查站内覆盖",
    refresh: "更新已有页面",
    monitor: "观察表现，先不改写",
    plan: "提前备稿",
    verify: "核实需求",
  };
  const intent = {
    informational: "信息型",
    navigational: "导航型",
    commercial: "商业调研型",
    transactional: "交易型",
    unknown: "待核实",
  };
  const dataSource = {
    saved: "已保存数据",
    wording: "查询措辞",
    AI: "AI 推断",
  };
  const status =
    ctx.intentSource === "AI"
      ? "AI"
      : ctx.intentSource === "saved"
        ? "saved"
        : "wording";
  add(t("Assignment", "编辑任务"), [
    [
      role,
      t(actions[ctx.action], task[ctx.action]),
      t("Score ", "机会分 ") + ctx.score,
      ctx.week
        ? t("Week of ", "排期周起始日 ") + ctx.week
        : t("Unscheduled", "未排期"),
    ].join(" · "),
    ctx.url ??
      t(
        "Proposed page. Check existing coverage before creating it.",
        "拟新增页。先确认站内是否已有相同意图的页面。",
      ),
    t(
      ctx.intent + " · " + status,
      intent[ctx.intent] + " · " + dataSource[status],
    ),
    draft.goal,
    ...(ctx.related.length
      ? [t("Related queries · ", "相关查询 · ") + ctx.related.join(" / ")]
      : []),
  ]);
  add(t("Search appearance", "搜索结果文案"), [
    t("Title · ", "标题 · ") + draft.title,
    t("Description · ", "描述 · ") + draft.meta,
  ]);
  add(t("Entities and attributes to verify", "待核实的实体与属性"), [
    draft.entities.join(" · "),
  ]);
  add(t("Outline", "内容结构"), [
    "H1 · " + draft.h1,
    ...draft.outline.flatMap((s) => [
      "H2 · " + s.heading,
      "H3 · " + s.subheading,
      s.detail,
      t("Evidence · ", "核查依据 · ") + s.proof,
    ]),
  ]);
  add(t("Reader questions", "读者问题"), draft.questions);
  add(
    t("Answer draft · verify before publication", "回答段落草稿 · 发布前核验"),
    [draft.answer],
  );
  const notes = comparison
    ? [
        t(
          "Organic result titles and snippets across " +
            comparison.hosts +
            " hosts. Verify findings on the full pages.",
          "自然搜索标题与摘要覆盖 " +
            comparison.hosts +
            " 个主机。结论需要回到原文核实。",
        ),
        ...(comparison.siteKnown
          ? []
          : [
              t(
                "Site identity unavailable. Results may include your own pages.",
                "站点域名未知，结果可能含本站页面。",
              ),
            ]),
        ...(comparison.signals.length
          ? comparison.signals.flatMap((s) => [
              t(s.name, names[s.name] ?? s.name) +
                " · " +
                (s.match === null
                  ? t("Check on your page", "请核实本站覆盖")
                  : s.match
                    ? t("Mentioned in excerpt", "摘录已提及")
                    : t(
                        "Missing from excerpt, check full page",
                        "摘录未提及，请核查全文",
                      )),
              ...s.sources,
            ])
          : [
              t(
                "No repeated signals across two hosts.",
                "未检测到至少两个主机重复提及的主题。",
              ),
            ]),
      ]
    : [
        t(
          "No results loaded. Compare competing examples and identify one unanswered reader question.",
          "尚未查询搜索结果。对照其他页面的案例，找出一个未解答的读者问题。",
        ),
      ];
  add(t("Search coverage checks", "竞品覆盖核查"), notes);
  add(
    t("Internal links", "内链与锚文本"),
    ctx.links.length
      ? ctx.links.map(
          (l) =>
            (ctx.role === "pillar"
              ? t("After the relevant overview", "对应小节概述后")
              : t("After the main answer", "核心问题回答后")) +
            " · " +
            l.anchor +
            " → " +
            (l.target ??
              t("Verify destination before linking", "核实目标页后再添加链接")),
        )
      : [
          t(
            "No related page in this group. Review the site before adding links.",
            "当前组无关联页面，请先核查站内其他页面。",
          ),
        ],
  );
  add(
    t("Writer checklist", "写作与验收清单"),
    [
      ...draft.tasks,
      t(
        "Verify all claims with a dated primary source and replace every placeholder.",
        "使用有日期的一手来源核查事实，替换所有占位符。",
      ),
      t(
        "Review intent overlap, page titles and link destinations before publishing.",
        "发布前检查意图重叠、网页标题及内链目标。",
      ),
    ],
    true,
  );
  const heading = t("Content brief", "写作 Brief") + " · " + ctx.keyword;
  const note = [
    source === "AI" ? t("AI draft", "AI 草稿") : t("Local draft", "本地草稿"),
    snapshot.market.country,
    snapshot.market.languageCode,
    snapshot.asOf,
  ].join(" · ");
  const markdown =
    [
      "# " + esc(heading),
      esc(note),
      ...groups.flatMap((g) => [
        "## " + g.heading,
        g.lines
          .map((line) => (g.check ? "- [ ] " : "- ") + esc(line))
          .join("\n"),
      ]),
    ].join("\n\n") + "\n";
  return { heading, note, groups, markdown };
}
