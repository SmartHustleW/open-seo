import { z } from "zod";
import { isSupportedLocationCode } from "./keyword-locations";

export const plannerLanguages = [
  ["en", "English", 1000],
  ["zh-CN", "Chinese (simplified)", 1017],
  ["zh-TW", "Chinese (traditional)", 1018],
  ["fr", "French", 1002],
  ["de", "German", 1001],
  ["ja", "Japanese", 1005],
  ["ko", "Korean", 1012],
  ["pt", "Portuguese", 1014],
  ["es", "Spanish", 1003],
] as const;

export const adsPlanSchema = z
  .object({
    projectId: z.string().min(1),
    mode: z.enum(["ideas", "history"]),
    keywords: z
      .array(
        z
          .string()
          .trim()
          .min(1)
          .max(80)
          .regex(/^[^\r\n]+$/),
      )
      .min(1)
      .max(100),
    locationCode: z.number().int().refine(isSupportedLocationCode),
    languageId: z
      .number()
      .int()
      .refine((id) => plannerLanguages.some(([, , value]) => value === id)),
  })
  .strict()
  .refine(
    (input) => input.mode === "history" || input.keywords.length <= 20,
    "Use at most 20 seeds for keyword ideas.",
  );

export type AdsPlan = z.infer<typeof adsPlanSchema>;
