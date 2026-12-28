import { requireOrgPermission } from "@/server/auth/org-gate";
import {
  latestForHosts,
  readDocuments,
} from "../audit/repositories/auditDocuments";
import { safeHostname } from "@/shared/safe-url";
import { eligiblePages, sources } from "@/shared/editorial/semanticSource";
import {
  semanticCorpus,
  originOf,
  analyzeTopic,
} from "@/shared/editorial/semanticAnalysis";
import { EditorialRepository as repository } from "./EditorialRepository";
import { checkCapacity } from "./EditorialService";
import { ProjectService } from "@/server/features/projects/services/ProjectService";
import { GscService } from "@/server/features/gsc/services/GscService";
import {
  GSC_API_MAX_ROW_LIMIT,
  resolveDateRange,
} from "@/server/features/gsc/searchAnalytics";
import {
  buildStrikingDistanceRows,
  sumSearchTotals,
} from "@/server/features/gsc/searchPerformanceReport";
import { buildTopicMap } from "@/shared/editorial/buildTopicMap";
import { buildContentBrief } from "@/shared/editorial/buildContentBrief";
import { enqueue, identity } from "@/shared/editorial/agentTasks";
import { publicationDay } from "@/shared/publication";

type Due = Awaited<ReturnType<typeof repository.due>>[number];

async function scan({ queue, role, organizationId }: Due, now: Date) {
  requireOrgPermission({ role }, { project: ["work"] });
  const { projectId, userId, property } = queue;
  const scope = { projectId, userId, property };
  const project = await ProjectService.getAccessibleProject(
    { userId, organizationId, role },
    projectId,
  );
  if (
    !project ||
    (await GscService.getConnection(projectId))?.siteUrl !== property
  )
    throw new Error("Project or property unavailable");
  const today = new Date(publicationDay());
  const range = resolveDateRange({ dateRange: "last_28_days" }, today);
  const week = resolveDateRange({ dateRange: "last_7_days" }, today);
  const nextScan = new Date(now.getTime() + 86400000).toISOString();
  // Re-enabling a schedule on the same day must not repeat the GSC reads.
  const latest = await repository.latestScan(queue.id);
  const before = await repository.read(scope);
  if (before.queue?.version !== queue.version || !before.queue.nextScan) return;
  if (latest?.endDate === week.endDate) {
    await repository.save(scope, before, {
      tasks: before.tasks,
      action: "reschedule",
      settings: { nextScan, lastFailure: null },
    });
    return;
  }
  const common = {
    projectId,
    type: "web",
    scope: "overall",
    dataState: "final",
  } as const;
  const priorStart = new Date(Date.parse(week.startDate) - 7 * 86400000)
    .toISOString()
    .slice(0, 10);
  const [keywords, trend] = await Promise.all([
    GscService.getPerformance({
      ...common,
      ...range,
      dimensions: ["query", "page"],
      rowLimit: GSC_API_MAX_ROW_LIMIT,
    }),
    GscService.getPerformance({
      ...common,
      startDate: priorStart,
      endDate: week.endDate,
      dimensions: ["date"],
      rowLimit: 14,
    }),
  ]);
  if (
    keywords.siteUrl !== property ||
    trend.siteUrl !== property ||
    (await GscService.getConnection(projectId))?.siteUrl !== property
  )
    throw new Error("Search Console property changed");
  const rows = buildStrikingDistanceRows(keywords.rows).rows;
  const urls = Array.from(new Set(rows.map((r) => r.page)));
  const run = urls.length
    ? await latestForHosts(projectId, new Set(urls.map(safeHostname)))
    : undefined;
  const sample = run ? (await readDocuments(projectId, run.id, urls)).rows : [];
  const accepted = eligiblePages(sample, property);
  const inventory = sources(accepted, new Map<string, never>(), sample);
  const topics = buildTopicMap(rows, Array.from(accepted.values()));
  const corpora = new Map<string, ReturnType<typeof semanticCorpus>>();
  const keys = new Set(before.tasks.map(identity));
  const items = [];
  for (const topic of topics) {
    if (items.length >= 5 || before.tasks.length + items.length >= 250) break;
    const origin = originOf(topic);
    if (origin && inventory.size && !corpora.has(origin))
      corpora.set(origin, semanticCorpus(origin, topics, inventory));
    const corpus = origin ? corpora.get(origin) : undefined;
    const analysis = corpus?.docs.size
      ? analyzeTopic(topic, corpus, property)
      : undefined;
    const { task } = buildContentBrief(
      {
        topics,
        range,
        auditDate: analysis && run ? run.startedAt.slice(0, 10) : null,
        analysis,
      },
      { topic },
      /\p{Script=Han}/u.test(topic.entity) ? "zh" : "en",
    );
    if (!task.host) continue;
    const key = identity({ ...task, host: task.host });
    if (keys.has(key)) continue;
    keys.add(key);
    items.push(task);
  }
  const tasks = enqueue(before.tasks, items);
  checkCapacity(tasks);
  const current = trend.rows.filter(
    (r) =>
      r.keys?.[0] && r.keys[0] >= week.startDate && r.keys[0] <= week.endDate,
  );
  const previous = trend.rows.filter(
    (r) => r.keys?.[0] && r.keys[0] >= priorStart && r.keys[0] < week.startDate,
  );
  const totals = current.length ? sumSearchTotals(current) : null;
  await repository.save(scope, before, {
    tasks,
    action: "daily",
    settings: { nextScan, lastFailure: null },
    scan: {
      ...week,
      added: tasks.length - before.tasks.length,
      clicks: totals?.clicks ?? null,
      impressions: totals?.impressions ?? null,
      priorClicks: previous.length ? sumSearchTotals(previous).clicks : null,
      reportedDays: current.length,
      priorDays: previous.length,
    },
  });
}

export async function scanEditorialQueues() {
  const now = new Date();
  const retry = new Date(now.getTime() + 3600000).toISOString();
  for (const item of await repository.due(now.toISOString())) {
    if (!(await repository.claim(item.queue, retry))) continue;
    try {
      await scan(item, now);
    } catch {
      await repository.fail(item.queue, retry);
      console.warn("[editorial] Scheduled scan unavailable, retrying later.");
    }
  }
}
