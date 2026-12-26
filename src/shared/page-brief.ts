import { z } from "zod";
import { intentSchema } from "./topic-groups";

const phrase = z.string().trim().min(1).max(256);
export const briefRequest = z
  .object({
    projectId: z.string().min(1),
    language: z.enum(["zh", "en"]),
    keyword: phrase,
    intent: intentSchema,
    role: z.enum(["pillar", "support"]),
    related: z.array(phrase).max(10),
    adjacent: z.array(phrase).max(8),
  })
  .strict();
export type BriefRequest = z.infer<typeof briefRequest>;

const line = z.string().trim().min(1);
export const draftSchema = z.object({
  title: line.max(160),
  meta: line.max(340),
  h1: line.max(180),
  goal: line.max(400),
  entities: z.array(line.max(130)).min(1).max(12),
  outline: z
    .array(
      z.object({
        heading: line.max(180),
        subheading: line.max(180),
        detail: line.max(500),
        proof: line.max(400),
      }),
    )
    .min(2)
    .max(8),
  questions: z.array(line.max(240)).min(2).max(6),
  answer: line.max(800),
  tasks: z.array(line.max(300)).min(2).max(6),
});
export type PageDraft = z.infer<typeof draftSchema>;
