import { z } from "zod";
import { briefRequest, draftSchema } from "./page-brief";

export const articleRequest = briefRequest
  .pick({
    projectId: true,
    keyword: true,
    role: true,
    intent: true,
    language: true,
  })
  .extend({
    brief: draftSchema
      .pick({
        h1: true,
        goal: true,
        entities: true,
        outline: true,
        questions: true,
      })
      .strict(),
  })
  .strict();
export type ArticleRequest = z.infer<typeof articleRequest>;

const plain = z
  .string()
  .trim()
  .min(1)
  .max(1500)
  .refine(
    (value) => !/[\r\n<>]|(?:https?:|www\.)|^#/i.test(value),
    "Expected one plain paragraph without links",
  );
export const articleResponse = z.object({
  introduction: plain,
  sections: z
    .array(z.object({ body: plain, example: plain }))
    .min(2)
    .max(8),
  conclusion: plain,
});
