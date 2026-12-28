import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  agentStatus,
  setAgent,
} from "@/server/features/keywords/services/emdashAgent";
import { requireProjectContext } from "./middleware";

const projectId = z.string().min(1);
export const loadEmdashAgent = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(z.object({ projectId }).strict())
  .handler(({ context }) => agentStatus(context));
export const toggleEmdashAgent = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(z.object({ projectId, enabled: z.boolean() }).strict())
  .handler(({ context, data }) => setAgent(context, data.enabled));
