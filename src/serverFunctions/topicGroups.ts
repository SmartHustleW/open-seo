import { createServerFn } from "@tanstack/react-start";
import { topicRequest } from "@/shared/topic-groups";
import { groupTopics } from "@/server/features/keywords/services/groupTopics";
import { requireProjectContext } from "./middleware";

export const suggestTopicGroups = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(topicRequest)
  .handler(({ context, data }) =>
    groupTopics(context.project, context, data.keywords),
  );
