import { z } from "zod";

const cachedKeywordRowSchema = z.object({
  keyword: z.string(),
  searchVolume: z.number().nullable(),
  trend: z.array(
    z.object({
      year: z.number(),
      month: z.number(),
      searchVolume: z.number(),
    }),
  ),
  cpc: z.number().nullable(),
  competition: z.number().nullable(),
  keywordDifficulty: z.number().nullable(),
  intent: z.enum([
    "informational",
    "commercial",
    "transactional",
    "navigational",
    "unknown",
  ]),
});

const providerSchema = z.enum(["dataforseo_ads", "dataforseo_labs"]);
export const keywordProvidersSchema = z.looseObject({
  ideas: providerSchema,
  // Volume, trend, CPC and ad competition can come from a local lookup.
  metrics: providerSchema,
});

export const keywordResultSchema = z.object({
  rows: z.array(cachedKeywordRowSchema),
  source: z.enum(["related", "suggestions", "ideas", "google_ads", "blended"]),
  usedFallback: z.boolean(),
  partial: z.boolean().optional(),
  // Older entries lack attribution. Never repeat a paid lookup just to add it.
  providers: keywordProvidersSchema.optional(),
});

// v5 blends suggestions and ideas. Never restore v4 collapsed variants.
export const KEYWORD_CACHE_VERSION = 5;

const serpResultItemSchema = z.object({
  rank: z.number().int(),
  title: z.string(),
  url: z.string(),
  domain: z.string(),
  description: z.string(),
  etv: z.number().nullable(),
  estimatedPaidTrafficCost: z.number().nullable(),
  referringDomains: z.number().nullable(),
  backlinks: z.number().nullable(),
  isNew: z.boolean(),
  rankChange: z.number().nullable(),
});

export const serpCacheSchema = z.object({
  requestedKeyword: z.string(),
  items: z.array(serpResultItemSchema),
  depth: z.number().int().positive(),
  reason: z.enum(["no_organic_results"]).optional(),
});
