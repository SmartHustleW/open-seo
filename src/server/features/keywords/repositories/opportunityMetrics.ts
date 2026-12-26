import { and, eq, asc, desc } from "drizzle-orm";
import { db } from "@/db";
import { savedKeywords, keywordMetrics } from "@/db/schema";
type Metric = typeof keywordMetrics.$inferSelect;

export async function listOpportunityMetrics(
  market: Pick<Metric, "projectId" | "locationCode" | "languageCode">,
) {
  return db
    .select({
      keyword: savedKeywords.keyword,
      volume: keywordMetrics.searchVolume,
      difficulty: keywordMetrics.keywordDifficulty,
      intent: keywordMetrics.intent,
      fetchedAt: keywordMetrics.fetchedAt,
    })
    .from(savedKeywords)
    .leftJoin(
      keywordMetrics,
      and(
        eq(keywordMetrics.projectId, savedKeywords.projectId),
        eq(keywordMetrics.keyword, savedKeywords.keyword),
        eq(keywordMetrics.locationCode, savedKeywords.locationCode),
        eq(keywordMetrics.languageCode, savedKeywords.languageCode),
      ),
    )
    .where(
      and(
        eq(savedKeywords.projectId, market.projectId),
        eq(savedKeywords.locationCode, market.locationCode),
        eq(savedKeywords.languageCode, market.languageCode),
      ),
    )
    .orderBy(desc(savedKeywords.createdAt), asc(savedKeywords.keyword))
    .limit(200);
}
