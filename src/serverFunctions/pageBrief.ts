import { createServerFn } from "@tanstack/react-start";
import { briefRequest } from "@/shared/page-brief";
import { draftPageBrief } from "@/server/features/keywords/services/draftPageBrief";
import { requireProjectContext } from "./middleware";

export const generatePageBrief = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(briefRequest)
  .handler(({ context, data }) =>
    draftPageBrief(context.project, context, data),
  );
