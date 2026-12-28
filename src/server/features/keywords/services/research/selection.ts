import type { KeywordResearchRow } from "@/types/keywords";
import type { EnrichedKeyword } from "./helpers";

export type KeywordSource = "related" | "suggestions" | "ideas";
export type KeywordMode = "auto" | KeywordSource;
/**
 * Where research rows actually came from. "google_ads" is not requestable as
 * a mode (it's the automatic source for countries Labs doesn't support), and
 * "blended" is auto mode's suggestions + ideas mix.
 */
export type ResearchSource = KeywordSource | "google_ads" | "blended";

// Apply after cache lookup as well. The legacy "google_ads" value refers
// to the DataForSEO dataset, even in markets without Labs coverage.
export function researchProviders(
  source: ResearchSource,
  locationName?: string,
) {
  const ads = "dataforseo_ads";
  const ideas = source === "google_ads" ? ads : "dataforseo_labs";
  return { ideas, metrics: locationName ? ads : ideas } as const;
}

export const MIN_NON_SEED_FOR_AUTO = 5;

export function countNonSeedKeywords(
  rows: EnrichedKeyword[],
  seedKeyword: string,
): number {
  const normalizedSeed = seedKeyword.trim().toLowerCase();
  return rows.filter((row) => row.keyword !== normalizedSeed).length;
}

export function partialResult(
  error: unknown,
  source: "suggestions" | "ideas",
  rows: EnrichedKeyword[],
) {
  if (
    !rows.length ||
    !(error instanceof Error) ||
    error.name !== "DataForSEOTimeoutError"
  )
    throw error;
  return { rows, source, usedFallback: false, partial: true };
}

export type ResearchResult = {
  rows: KeywordResearchRow[];
  source: ResearchSource;
  usedFallback: boolean;
  partial?: boolean;
};
