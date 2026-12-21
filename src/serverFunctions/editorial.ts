import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireProjectContext } from "./middleware";
import { EditorialService } from "@/server/features/editorial/EditorialService";
import { editSchema } from "@/shared/editorial/commands";
import { AppError } from "@/server/lib/errors";

const scope = z.object({
  projectId: z.string().min(1),
  owner: z.string().min(1),
  property: z.string().min(1).max(512),
});
function authorized(
  data: z.infer<typeof scope>,
  context: { userId: string; projectId: string },
) {
  if (data.owner !== context.userId || data.projectId !== context.projectId)
    throw new AppError("FORBIDDEN");
  return {
    userId: context.userId,
    projectId: context.projectId,
    property: data.property,
  };
}
export const getEditorialQueue = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(scope)
  .handler(({ data, context }) =>
    EditorialService.view(authorized(data, context)),
  );
export const editEditorialQueue = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(
    scope.extend({
      version: z.number().int().nonnegative(),
      command: editSchema,
    }),
  )
  .handler(({ data, context }) =>
    EditorialService.edit(
      authorized(data, context),
      data.version,
      data.command,
    ),
  );
export const getEditorialHistory = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(scope.extend({ id: z.uuid() }))
  .handler(({ data, context }) =>
    EditorialService.history(authorized(data, context), data.id),
  );
