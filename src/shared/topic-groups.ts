import { z } from "zod";

export const intentSchema = z.enum([
  "informational",
  "commercial",
  "transactional",
  "navigational",
  "unknown",
]);
export const topicRequest = z
  .object({
    projectId: z.string().min(1),
    keywords: z.array(z.string().trim().min(1).max(256)).min(2).max(50),
  })
  .strict();
export const topicResponse = z.object({
  groups: z
    .array(
      z.object({
        pages: z
          .array(z.object({ id: z.number().int(), intent: intentSchema }))
          .min(1)
          .max(50),
      }),
    )
    .min(1)
    .max(50),
});
export type TopicGroups = z.infer<typeof topicResponse>["groups"];
