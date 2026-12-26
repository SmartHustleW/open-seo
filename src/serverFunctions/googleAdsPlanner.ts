import { createServerFn } from "@tanstack/react-start";
import { PlannerService } from "@/server/features/google-ads/PlannerService";
import { adsPlanSchema } from "@/shared/google-ads-planner";
import { keywordSuggestionsSchema } from "@/types/schemas/keywords";
import { requireProjectContext } from "./middleware";

export const adsPlannerAvailable = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(keywordSuggestionsSchema)
  .handler(({ context }) => PlannerService.available(context));

export const runAdsPlan = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(adsPlanSchema)
  .handler(({ context, data }) => PlannerService.run(context, data));
