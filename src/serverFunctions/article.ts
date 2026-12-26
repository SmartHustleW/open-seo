import { createServerFn } from "@tanstack/react-start";
import { articleRequest } from "@/shared/article";
import { writeArticle } from "@/server/features/keywords/services/writeArticle";
import { requireProjectContext } from "./middleware";

export const generateArticle = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(articleRequest)
  .handler(({ context, data }) => writeArticle(context.project, context, data));
