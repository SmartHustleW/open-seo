import { createServerFn } from "@tanstack/react-start";
import {
  compareSearchConsole,
  trendComparisonSchema,
} from "@/server/features/gsc/trendComparison";
import { requireProjectContext } from "./middleware";

export const compareTrendQuery = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(trendComparisonSchema)
  .handler(({ context, data }) =>
    compareSearchConsole({ ...data, projectId: context.projectId }),
  );
