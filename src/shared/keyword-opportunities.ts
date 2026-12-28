import { z } from "zod";

export const actions = {
  refresh: "Update page",
  plan: "Plan ahead",
  create: "Check content gap",
  monitor: "Monitor",
  verify: "Verify demand",
};
export const reviewSchema = z
  .object({
    projectId: z.string().min(1),
    keyword: z.string().trim().min(1).max(256),
    action: z.enum(["refresh", "plan", "create", "monitor", "verify"]),
    score: z.number().int().min(0).max(100).nullable(),
    hasPage: z.boolean(),
  })
  .strict();
