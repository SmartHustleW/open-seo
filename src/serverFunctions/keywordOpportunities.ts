import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { reviewSchema } from "@/shared/keyword-opportunities";
import { opportunitySnapshot } from "@/server/features/keywords/services/opportunitySnapshot";
import { reviewOpportunity } from "@/server/features/keywords/services/opportunityReview";
import { requireProjectContext } from "./middleware";

export const loadKeywordOpportunities = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(z.object({ projectId: z.string().min(1) }).strict())
  .handler(async ({ context }) => ({
    ...(await opportunitySnapshot(context.project)),
    draftOwner: context.userId,
  }));

export const reviewKeywordOpportunity = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(reviewSchema)
  .handler(({ context, data }) =>
    reviewOpportunity(context.project, context, data),
  );
