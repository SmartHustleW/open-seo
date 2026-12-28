import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { emdashReport } from "@/server/features/keywords/services/emdashReport";
import { emdashReader } from "@/server/features/keywords/services/cmsDraft";
import { reviewEmdash } from "@/server/features/keywords/services/opportunityReview";
import { AppError } from "@/server/lib/errors";
import { requireProjectContext } from "./middleware";

const projectId = z.string().min(1);
export const loadEmdashReport = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(z.object({ projectId }).strict())
  .handler(({ context }) => emdashReport(context));

export const getEmdashAdvice = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(
    z
      .object({
        projectId,
        title: z.string().trim().min(1).max(240),
        headings: z.array(z.string().max(160)).max(6),
        queries: z.array(z.string().max(256)).max(5),
        reasons: z.array(z.string().max(100)).max(4),
      })
      .strict(),
  )
  .handler(async ({ context, data }) => {
    if (!(await emdashReader(context))) throw new AppError("FORBIDDEN");
    return reviewEmdash(context.project, context, data);
  });
