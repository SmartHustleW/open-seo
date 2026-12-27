import { sortBy } from "remeda";
import { z } from "zod";
import { briefGuidance } from "@/shared/editorial/briefGuidance";
import { subject } from "@/shared/editorial/queryAttributes";
import { draftSchema } from "@/shared/page-brief";
import { safeHttpUrl } from "@/shared/safe-url";
import type { GscSearchAnalyticsRow } from "@/server/lib/gscClient";
import { trafficFlags } from "./emdashAnalysis";
import type { emdashReport } from "./emdashReport";

type Report = Extract<
  Awaited<ReturnType<typeof emdashReport>>,
  { status: "ready" }
>;
type Page = Report["pages"][number];
const url = z.string().refine((value) => !!safeHttpUrl(value));
const counts = z.object({ clicks: z.number(), impressions: z.number() });
const brief = z.object({
  id: z.string(),
  url: url.nullable(),
  keyword: z.string(),
  language: z.enum(["zh", "en"]),
  priority: z.number(),
  reasons: z.array(z.string()),
  related: z.array(z.string()),
  links: z.array(z.object({ anchor: z.string(), target: url })),
  pending: z.boolean(),
  partial: z.boolean(),
  prior: counts.nullable(),
  recent: counts.nullable(),
  draft: draftSchema,
});
const range = z.object({ startDate: z.string(), endDate: z.string() });
export const weekSchema = z.object({
  range,
  previousRange: range,
  matched: z.number(),
  indexed: z.number(),
  truncated: z.boolean(),
  prior: counts.nullable(),
  recent: counts.nullable(),
  declining: z.number(),
  losses: z.array(
    z.object({ title: z.string(), url, prior: z.number(), recent: z.number() }),
  ),
});
export const dailySchema = z.object({
  date: z.string(),
  pages: z.number(),
  queued: z.number(),
  declining: z.number(),
  overlaps: z.number(),
  gaps: z.number().nullable(),
  gsc: z.string(),
  range,
  previousRange: range,
  incomplete: z.boolean(),
  briefs: z.array(brief),
});

function line(text: string, max: number) {
  return text.replace(/\s+/g, " ").trim().slice(0, max);
}
function updateBrief(report: Report, page: Page, languageCode: string) {
  const keyword = page.queries[0]?.query ?? page.title;
  const zh =
    /^zh\b/i.test(page.locale ?? languageCode) ||
    /\p{Script=Han}/u.test(page.title);
  const t = (en: string, cn: string) => (zh ? cn : en);
  const guidance = briefGuidance(keyword, subject(keyword), zh);
  const focus = page.headings[0] ?? page.title;
  const shared = report.conflicts.find((c) =>
    c.pages.some((p) => p.url === page.url),
  );
  const links = report.links
    .filter((l) => l.from === page.url)
    .map((l) => ({ anchor: l.anchor, target: l.to }));
  const { decline, low } = trafficFlags(page);
  const goal = decline
    ? t(
        "Investigate lost clicks before rewriting. Compare the affected queries, rankings and seasonality.",
        "先检查点击下降对应的查询、排名和季节变化，再决定改写范围。",
      )
    : shared
      ? t(
          "Separate the intent of the overlapping pages before changing their scope.",
          "先确认共同查询对应的读者需求，再调整各页范围。",
        )
      : low
        ? t(
            "Align the title and opening answer with the leading query. Verify the visible search snippet.",
            "对照主要查询检查标题与首段，核实搜索结果实际展示的摘要。",
          )
        : t(
            "Check time-sensitive claims and replace obsolete examples.",
            "复核时效性信息，替换过期示例。",
          );
  const tasks = [
    goal,
    shared
      ? t("Compare intent across pages for ", "比较多页的搜索意图 · ") +
        shared.query
      : t(
          "Check the revised page against the original before release.",
          "发布前逐段对照原文。",
        ),
    ...links.map((l) =>
      line(t("Check link context for ", "确认内链语境 · ") + l.anchor, 300),
    ),
  ];
  const second = page.headings.find(
    (h) => h !== focus && h !== guidance.heading,
  );
  const primary = focus === guidance.heading ? page.title : focus;
  return brief.parse({
    id: page.id,
    url: page.url,
    keyword,
    language: zh ? "zh" : "en",
    priority: page.priority,
    reasons: page.reasons,
    related: page.queries.slice(1).map((q) => q.query),
    links,
    pending: page.pending,
    partial: page.partial,
    prior: page.prior,
    recent: page.recent,
    draft: {
      title: line(page.title, 160),
      h1: line(page.title, 180),
      meta: line(page.title, 180),
      goal: line(goal + t(" Focus on ", "重点查询 · ") + keyword, 400),
      entities: [
        ...new Set([keyword, ...page.entities].map((s) => line(s, 130))),
      ].slice(0, 10),
      outline: [
        {
          heading: line(primary, 170),
          subheading: t("Reader question", "读者问题"),
          detail: line(
            t(
              "Give a direct answer to the search behind ",
              "直接回答该查询背后的问题 · ",
            ) + keyword,
            500,
          ),
          proof: t(
            "Check the live page and cite a dated primary source.",
            "核查线上原文，并引用注明日期的一手资料。",
          ),
        },
        { ...guidance, heading: second ?? guidance.heading },
      ],
      questions: [
        line(
          t("What would a reader searching for ", "搜索该词的读者需要什么 · ") +
            keyword +
            (zh ? "？" : " need?"),
          240,
        ),
        line(guidance.faq, 240),
      ],
      answer: t(
        "Check the answer against current sources before editing.",
        "编辑前用最新资料核对答案。",
      ),
      tasks,
    },
  });
}
export function dailyDigest(report: Report, languageCode: string) {
  const queue = report.pages.filter((p) => p.priority > 0);
  return dailySchema.parse({
    date: report.today,
    pages: report.pages.length,
    queued: queue.length,
    declining: queue.filter((p) => trafficFlags(p).decline).length,
    overlaps: report.conflicts.length,
    gaps: report.saved === null ? null : report.gaps.length,
    gsc: report.gsc.status,
    range: report.gsc.range,
    previousRange: report.gsc.previousRange,
    incomplete:
      report.truncated ||
      report.gsc.truncated ||
      !!report.skipped ||
      !!report.unmapped ||
      report.pages.some((p) => p.partial),
    briefs: queue.slice(0, 10).map((p) => updateBrief(report, p, languageCode)),
  });
}

// The end of the existing final-data window already includes Google's reporting lag.
export function fullWeeks(end: string) {
  const day = new Date(end);
  const offset = day.getUTCDay();
  const date = (days: number) =>
    new Date(day.getTime() - (offset + days) * 86400000)
      .toISOString()
      .slice(0, 10);
  return {
    range: { startDate: date(6), endDate: date(0) },
    previousRange: { startDate: date(13), endDate: date(7) },
  };
}
const byUrl = (rows: GscSearchAnalyticsRow[]) =>
  new Map(rows.map((r) => [r.keys?.[0], r]));
export function weeklyDigest(
  report: Report,
  current: GscSearchAnalyticsRow[],
  previous: GscSearchAnalyticsRow[],
  limit: number,
) {
  const now = byUrl(current),
    before = byUrl(previous);
  let matched = 0;
  const prior = { clicks: 0, impressions: 0 },
    recent = { clicks: 0, impressions: 0 };
  const losses = [];
  for (const page of report.pages) {
    if (!page.url) continue;
    const a = before.get(page.url),
      b = now.get(page.url);
    if (!a || !b) continue;
    matched++;
    prior.clicks += a.clicks;
    recent.clicks += b.clicks;
    prior.impressions += a.impressions;
    recent.impressions += b.impressions;
    if (b.clicks < a.clicks)
      losses.push({
        title: page.title,
        url: page.url,
        prior: a.clicks,
        recent: b.clicks,
      });
  }
  return weekSchema.parse({
    ...fullWeeks(report.gsc.range.endDate),
    indexed: report.pages.length,
    matched,
    truncated:
      report.truncated ||
      !!report.skipped ||
      current.length >= limit ||
      previous.length >= limit,
    prior: matched ? prior : null,
    recent: matched ? recent : null,
    declining: losses.length,
    losses: sortBy(losses, [(l) => l.prior - l.recent, "desc"]).slice(0, 5),
  });
}
