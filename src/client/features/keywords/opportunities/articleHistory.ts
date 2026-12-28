import { z } from "zod";
import { normalizeKeyword } from "@/shared/keyword-text";
import { articleLimit } from "@/shared/articleReview";
import type { Language, Context } from "./pageBrief";
import type { Snapshot } from "./scoring";

const historySchema = z
  .array(
    z
      .object({
        saved: z.number().int().nonnegative(),
        text: z.string().min(1).max(articleLimit),
      })
      .strict(),
  )
  .max(5);
type History = z.infer<typeof historySchema>;
export type DraftScope = {
  draftOwner: string;
  market: Pick<Snapshot["market"], "locationCode" | "languageCode">;
};
export function articleKey(
  projectId: string,
  { draftOwner, market }: DraftScope,
  ctx: Pick<Context, "keyword" | "url">,
  language: Language,
) {
  return JSON.stringify([
    "openseo-article-v1",
    draftOwner,
    projectId,
    market.locationCode,
    market.languageCode,
    normalizeKeyword(ctx.keyword),
    ctx.url,
    language,
  ]);
}
export function loadHistory(key: string) {
  try {
    const raw = localStorage.getItem(key);
    return historySchema.parse(raw === null ? [] : JSON.parse(raw));
  } catch {
    return null;
  }
}
export function changeHistory(
  key: string,
  previous: History,
  text: string | null,
) {
  const current = loadHistory(key);
  if (!current || JSON.stringify(current) !== JSON.stringify(previous))
    throw new Error(
      "History changed or unavailable. Reopen the editor to reload versions.",
    );
  const next =
    text === null
      ? []
      : historySchema.parse(
          [
            { text, saved: Date.now() },
            ...current.filter((item) => item.text !== text),
          ].slice(0, 5),
        );
  try {
    if (text === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(next));
  } catch {
    throw new Error(
      "Browser storage unavailable. Download your draft to keep it.",
    );
  }
  return next;
}
