import { waitUntil } from "cloudflare:workers";
import { runBatch } from "@/db/runBatch";
import type { EnsuredProject } from "@/middleware/ensure-user/types";
import { withResearchAdmission } from "@/server/billing/researchSpend";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import { AiVisibilityRepository } from "@/server/features/ai-visibility/repositories/AiVisibilityRepository";
import { writeResearchKeywords } from "@/server/features/ai-visibility/repositories/aiVisibilityConfigurationRepository";
import { researchWebsite } from "@/server/features/projects/services/websiteResearch";
import { AppError } from "@/server/lib/errors";
import { getSuggestions } from "./seedSources";

/**
 * Saves topics for a project that has none, from the same website research
 * AI visibility setup runs, without competitors. They go in the same Prompt
 * Research keywords, so setup later reuses them. Nothing here touches AI
 * visibility setup or creates a tracker, so nothing recurring is billed.
 */
async function generate(
  project: EnsuredProject,
  customer: BillingCustomerContext,
) {
  if (!project.domain)
    throw new AppError(
      "VALIDATION_ERROR",
      "Add your website in project settings to get suggestions.",
    );
  // Setup in another tab may have saved topics since the page loaded.
  if ((await AiVisibilityRepository.listResearchKeywords(project.id)).length)
    return;
  const domain = project.domain;
  // Any positive balance admits the run, holding some of it so a burst of
  // these can't all start on one balance; it bills its actual spend at the end.
  const work = withResearchAdmission(
    customer,
    "You need usage credits to generate suggestions.",
    () =>
      researchWebsite(
        domain,
        project,
        { ...customer, projectId: project.id },
        { skipCompetitors: true },
      ),
  ).then((research) =>
    runBatch((tx) =>
      writeResearchKeywords(tx, project.id, [
        ...research.suggestedTopics.map((topic) => topic.name),
        ...research.suggestedKeywords,
      ]),
    ),
  );
  // Keep the paid run, its billing and the save alive if the tab closes.
  waitUntil(work.catch(() => undefined));
  await work;
}

export const KeywordSuggestionService = { getSuggestions, generate };
