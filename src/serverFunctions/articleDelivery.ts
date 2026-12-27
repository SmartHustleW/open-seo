import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  cmsDestination,
  sendCmsDraft,
} from "@/server/features/keywords/services/cmsDraft";
import { articleImpact } from "@/server/features/keywords/services/articleImpact";
import { sendDraftSchema } from "@/shared/cmsDraft";
import { publicationSchema } from "@/shared/publication";
import { requireProjectContext } from "./middleware";

const projectId = z.string().min(1);
export const getCmsTarget = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(z.object({ projectId }).strict())
  .handler(({ context }) => cmsDestination(context));
export const createCmsDraft = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(sendDraftSchema)
  .handler(({ context, data }) => sendCmsDraft(context, data));
export const getArticleImpact = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(publicationSchema.extend({ projectId }).strict())
  .handler(({ context, data }) =>
    articleImpact(context.projectId, data.page, data.date),
  );
