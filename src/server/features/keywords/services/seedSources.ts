import { sortBy } from "remeda";
import type { EnsuredProject } from "@/middleware/ensure-user/types";
import { AiVisibilityRepository } from "@/server/features/ai-visibility/repositories/AiVisibilityRepository";
import { KeywordResearchRepository } from "../repositories/KeywordResearchRepository";
import { GscApiError } from "@/server/lib/gscErrors";
import {
  KeywordSuggestionReason,
  type SeedSourceId,
  type seedSourceStates,
} from "@/shared/keyword-suggestions";
import { resolveDateRange } from "@/server/features/gsc/searchAnalytics";
import { bestPagePerQuery } from "@/server/features/gsc/searchPerformanceReport";
import {
  GscNotConnectedError,
  GscService,
  isExpectedGrantFailure,
} from "@/server/features/gsc/services/GscService";
import { normalizeKeyword } from "@/shared/keyword-text";

type Project = Pick<
  EnsuredProject,
  "id" | "domain" | "locationCode" | "languageCode"
>;
type Candidate = { keyword: string; reason: KeywordSuggestionReason };
type State = (typeof seedSourceStates)[number];
type SeedBatch = { state: State; rows: Candidate[]; goalKeyword?: Candidate };
type SeedReader = (project: Project) => Promise<SeedBatch>;

const MAX_SUGGESTIONS = 10;
// A longer search returns results that drift off topic, so only short seed
// phrases are suggested. The long tail is in their results.
const MAX_SEED_WORDS = 3;
// Where the site's best page ranks, rounded: just below the top 3, then page 2.
// Lower on page 1 is too far from the top 3 to call close. Each band gets its
// own slots, since higher-ranked searches have far more impressions and would
// otherwise crowd out page 2.
const SEARCH_CONSOLE_BANDS = [
  { reason: KeywordSuggestionReason.CloseToTopThree, first: 4, last: 6 },
  { reason: KeywordSuggestionReason.CloseToPageOne, first: 11, last: 20 },
];
const MAX_PER_SEARCH_CONSOLE_BAND = 3;
// query x page fans out, so the bands need many rows to show up.
const QUERY_PAGE_ROW_LIMIT = 1000;

function isSeedPhrase(keyword: string) {
  return keyword.trim().split(/\s+/).length <= MAX_SEED_WORDS;
}

function batch(rows: Candidate[]): SeedBatch {
  return { state: rows.length ? "ready" : "empty", rows };
}

async function searchConsole({ id: projectId }: Project): Promise<SeedBatch> {
  try {
    const { rows } = await GscService.getPerformance({
      projectId,
      ...resolveDateRange({ dateRange: "last_28_days" }),
      type: "web",
      dimensions: ["query", "page"],
      rowLimit: QUERY_PAGE_ROW_LIMIT,
    });
    const searches = sortBy(
      bestPagePerQuery(rows).filter((row) => isSeedPhrase(row.query)),
      [(row) => row.impressions, "desc"],
    );
    const bands = SEARCH_CONSOLE_BANDS.map(({ reason, first, last }) =>
      searches
        .filter((row) => {
          const rank = Math.round(row.position);
          return rank >= first && rank <= last;
        })
        .map(({ query, clicks }) => ({
          suggestion: { keyword: query, reason },
          clicks,
        })),
    );
    const top = sortBy(bands.flat(), [(row) => row.clicks, "desc"])[0];
    return {
      ...batch(
        bands.flatMap((band) =>
          band
            .slice(0, MAX_PER_SEARCH_CONSOLE_BAND)
            .map((row) => row.suggestion),
        ),
      ),
      goalKeyword: top && top.clicks >= 100 ? top.suggestion : undefined,
    };
  } catch (error) {
    if (error instanceof GscApiError) {
      if (error.status === 429) return { state: "rate_limited", rows: [] };
      if (error.apiDisabled || error.status >= 500)
        return { state: "unavailable", rows: [] };
    }
    if (error instanceof GscNotConnectedError || isExpectedGrantFailure(error))
      return { state: "disconnected", rows: [] };
    throw error;
  }
}

// No billing credentials, refreshes or writes are available to this registry.
const readers: Record<SeedSourceId, SeedReader> = {
  gsc: searchConsole,
  topics: async (project) => {
    const topics = await AiVisibilityRepository.listResearchKeywords(
      project.id,
    );
    return batch(
      topics.map((keyword) => ({
        keyword,
        reason: KeywordSuggestionReason.FromYourSite,
      })),
    );
  },
  saved: async (project) => {
    const rows = await KeywordResearchRepository.listSavedSeeds({
      projectId: project.id,
      locationCode: project.locationCode,
      languageCode: project.languageCode,
    });
    return batch(
      rows.map(({ keyword }) => ({
        keyword,
        reason: KeywordSuggestionReason.SavedKeyword,
      })),
    );
  },
};

export async function getSuggestions(
  project: Project,
  sources: SeedSourceId[] = ["gsc", "topics"],
) {
  const batches = await Promise.all(
    sources.map(async (source) => ({
      source,
      ...(await readers[source](project)),
    })),
  );
  const merged = new Map<string, Candidate & { sources: SeedSourceId[] }>();
  const sourceReports = batches.map(({ source, state, rows }) => {
    let contributed = 0;
    for (const row of rows) {
      const keyword = normalizeKeyword(row.keyword);
      if (!keyword || !isSeedPhrase(keyword)) continue;
      const existing = merged.get(keyword);
      if (existing) {
        if (!existing.sources.includes(source)) existing.sources.push(source);
      } else if (merged.size < MAX_SUGGESTIONS) {
        merged.set(keyword, { keyword, reason: row.reason, sources: [source] });
        contributed++;
      }
    }
    return { source, state, contributed };
  });
  const gsc = sourceReports.find((r) => r.source === "gsc");
  const topics = sourceReports.find((r) => r.source === "topics");
  return {
    goalKeyword: batches.find((b) => b.source === "gsc")?.goalKeyword ?? null,
    suggestions: [...merged.values()],
    sourceReports,
    canGenerate: Boolean(project.domain) && topics?.state === "empty",
    // null means the connection was not checked or its status is unknown.
    searchConsoleConnected:
      !gsc || gsc.state === "unavailable" || gsc.state === "rate_limited"
        ? null
        : gsc.state !== "disconnected",
  };
}
