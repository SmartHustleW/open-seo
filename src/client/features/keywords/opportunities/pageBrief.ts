import { briefGuidance } from "@/shared/editorial/briefGuidance";
import { attributes, subject } from "@/shared/editorial/queryAttributes";
import { safeHostname, safeHttpUrl } from "@/shared/safe-url";
import type { BriefRequest, PageDraft } from "@/shared/page-brief";
import type { SerpResultItem } from "@/types/keywords";
import type { buildPlan } from "./topicPlan";

type Plan = ReturnType<typeof buildPlan>;
export type Language = BriefRequest["language"];
type SearchRow = Pick<SerpResultItem, "rank" | "title" | "description" | "url">;

function address(value: string | null) {
  const safe = safeHttpUrl(value);
  if (!safe) return null;
  const url = new URL(safe);
  return url.origin + url.pathname;
}

export function briefContext(plan: Plan, id: number) {
  const group = plan.topics.find(
    (t) => t.pillar.id === id || t.supports.some((page) => page.id === id),
  );
  if (!group) throw new Error("Choose a page in this map.");
  const pages = [group.pillar, ...group.supports];
  const page = pages.find((p) => p.id === id);
  if (!page) throw new Error("Missing page");
  const role =
    group.pillar === page ? ("pillar" as const) : ("support" as const);
  const url = address(page.url);
  const links = group.links.flatMap((link) => {
    if (link.from !== id) return [];
    const dest = pages.find((p) => p.id === link.to);
    if (!dest || dest === page) return [];
    const target = address(dest.url);
    if (
      target &&
      url &&
      (url === target || new URL(target).origin !== new URL(url).origin)
    )
      return [];
    return [{ anchor: link.anchor, target }];
  });
  return {
    role,
    url,
    links,
    keyword: page.keyword,
    intent: page.intent,
    intentSource: page.source,
    action: page.action,
    score: page.score,
    week: plan.calendar.find((task) => task.id === id)?.weekOf ?? null,
    related: page.terms.slice(1).map((t) => t.keyword),
  };
}
export type Context = ReturnType<typeof briefContext>;

export function localDraft(ctx: Context, lang: Language): PageDraft {
  const zh = lang === "zh";
  const t = (en: string, cn: string) => (zh ? cn : en);
  const kw = ctx.keyword;
  const need = {
    commercial: t(
      "Compare realistic options and choose one that fits the reader’s constraints.",
      "比较可行方案，帮助读者根据限制条件做选择。",
    ),
    informational: t(
      "Explain the subject and demonstrate the next step with an example.",
      "解释核心概念，用实例演示下一步。",
    ),
    transactional: t(
      "Show how to complete the action and what to check first.",
      "说明操作前的核对项和完成流程。",
    ),
    navigational: t(
      "Identify the official destination and verify the access route.",
      "确认官方入口，核实访问路径。",
    ),
    unknown: t(
      "Check the search results to confirm what readers need before drafting.",
      "动笔前先查看搜索结果，核实读者的实际需求。",
    ),
  }[ctx.intent];
  const terms = [kw, ...ctx.related];
  const entity = subject(kw);
  const guides = new Map<string, ReturnType<typeof briefGuidance>>();
  for (const term of terms) {
    const guide = briefGuidance(term, entity, zh);
    guides.set(guide.heading, guide);
  }
  const pillar = ctx.role === "pillar";
  const intro = {
    heading: t("Who needs " + kw + "?", "谁需要「" + kw + "」？"),
    subheading: t("Decisions and constraints", "决策条件"),
    detail: need,
    proof: t(
      "Check the intended audience against a real customer question.",
      "用真实用户问题核实目标读者和需求。",
    ),
  };
  const suffix = pillar
    ? t("Options and practical examples", "选择方法与实例")
    : t("Practical steps and checks", "具体步骤与核查要点");
  const goal =
    need +
    " " +
    (pillar
      ? t(
          "Summarize related decisions and link to detailed guides.",
          "概括相关决策，链接至分主题详解。",
        )
      : t(
          "Resolve this specific question and refer broader decisions to the pillar.",
          "解决当前具体问题，把综合选择留给核心页。",
        ));
  const outline = [
    intro,
    ...[...guides.values()].map(({ heading, subheading, detail, proof }) => ({
      heading,
      subheading,
      detail,
      proof,
    })),
  ];
  return {
    title: kw + " | " + suffix,
    meta: t(
      "Explore " +
        kw +
        " with a worked example, key constraints and checks before your next step.",
      "了解「" +
        kw +
        "」的适用条件，通过实例掌握关键步骤，并核对行动前的注意事项。",
    ),
    h1: kw,
    goal,
    entities: [
      ...new Set([...terms, ...ctx.links.map((l) => l.anchor)].map(subject)),
    ].slice(0, 12),
    outline,
    questions: [intro.heading, ...[...guides.values()].map((g) => g.faq)],
    answer: t(
      kw +
        " helps [audience] achieve [verified outcome] when [condition]. For example, [documented case]. Check [limitation] before proceeding. Source [publisher, date and URL].",
      "在［适用条件］下，「" +
        kw +
        "」可以帮助［目标用户］实现［已核实结果］。例如，［有出处的案例］。行动前需核对［限制条件］。来源［发布方、日期和网址］。",
    ),
    tasks: [
      t(
        "Answer the main question in the opening paragraph and verify every placeholder.",
        "首段直接回答核心问题，逐项核实并替换占位符。",
      ),
      t(
        "Include one reproducible example and one exception.",
        "提供一个可复现的例子和一个例外情况。",
      ),
    ],
  };
}

// Compare observed wording only. Never infer absence from missing search results.
export function compareSnippets(
  items: SearchRow[],
  domain: string | null,
  page: string | null,
  excerpt: string,
) {
  const hosts = [
    safeHostname(page),
    domain
      ? safeHostname(
          /^https?:\/\//i.test(domain) ? domain : "https://" + domain,
        )
      : null,
  ].filter((h) => h !== null);
  const results = items.slice(0, 10).flatMap((item) => {
    const host = safeHostname(item.url);
    const url = address(item.url);
    if (
      !host ||
      !url ||
      hosts.some((h) => host === h || host.endsWith("." + h))
    )
      return [];
    return [
      {
        host,
        url,
        rank: item.rank,
        text: (item.title + " " + item.description).normalize("NFKC"),
      },
    ];
  });
  const own = excerpt.normalize("NFKC").trim();
  const signals = attributes.flatMap(([name, pattern]) => {
    const matches = results.filter((row) => pattern.test(row.text));
    const sources = [...new Map(matches.map((r) => [r.host, r.url])).values()];
    if (sources.length < 2) return [];
    return [{ name, sources, match: own ? pattern.test(own) : null }];
  });
  return {
    hosts: new Set(results.map((r) => r.host)).size,
    signals,
    compared: !!own,
    siteKnown: hosts.length > 0,
  };
}
export type Comparison = ReturnType<typeof compareSnippets>;
