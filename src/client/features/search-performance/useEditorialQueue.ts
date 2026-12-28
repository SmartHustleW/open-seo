import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  editEditorialQueue,
  getEditorialQueue,
} from "@/serverFunctions/editorial";
import { applyEdit, editSchema, type Edit } from "@/shared/editorial/commands";
import { parseQueue } from "@/shared/editorial/agentTasks";

function subscribe(notify: () => void) {
  window.addEventListener("storage", notify);
  window.addEventListener("openseo-queue-change", notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener("openseo-queue-change", notify);
  };
}

function read(key: string) {
  try {
    return localStorage.getItem(key) ?? "[]";
  } catch {
    return null;
  }
}

type Scope = { projectId: string; owner: string; property: string };

export function useEditorialQueue(scope: Scope, show: () => void) {
  const { projectId, owner, property } = scope;
  const key = JSON.stringify([
    "openseo-agent-queue-v1",
    owner,
    projectId,
    property,
  ]);
  const raw = useSyncExternalStore(
    subscribe,
    () => read(key),
    () => null,
  );
  const local = useMemo(() => {
    try {
      return raw === null ? [] : parseQueue(raw);
    } catch {
      return null;
    }
  }, [raw]);
  const client = useQueryClient();
  const queryKey = ["editorial", owner, projectId, property];
  const query = useQuery({
    queryKey,
    queryFn: () => getEditorialQueue({ data: scope }),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const server = query.data;
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const localMode = !server?.version && !!local?.length;
  const tasks = localMode ? local : (server?.tasks ?? []);

  async function save(input: Edit) {
    if (busy.current || !server) return null;
    const parsed = editSchema.safeParse(input);
    if (!parsed.success) {
      toast.error("Check the task details and batch size.");
      return null;
    }
    const command = parsed.data;
    let next;
    try {
      next = applyEdit(
        command.type === "migrate" ? server.tasks : tasks,
        command,
        property,
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Check the task details.",
      );
      return null;
    }
    busy.current = true;
    setPending(true);
    try {
      if (localMode && command.type !== "migrate") {
        if (read(key) !== raw) throw new Error("CONFLICT");
        localStorage.setItem(key, JSON.stringify(next));
        window.dispatchEvent(new Event("openseo-queue-change"));
        return next;
      }
      await client.cancelQueries({ queryKey });
      const updated = await editEditorialQueue({
        data: { ...scope, version: server.version, command },
      });
      client.setQueryData(queryKey, updated);
      if (command.type === "migrate") {
        try {
          if (read(key) === raw) localStorage.removeItem(key);
          window.dispatchEvent(new Event("openseo-queue-change"));
        } catch {
          toast.info("Synced. A local copy remains in this browser.");
        }
      }
      return updated.tasks;
    } catch (error) {
      if (error instanceof Error && error.message === "CONFLICT") {
        toast.error(
          "Another edit was saved. Review the refreshed queue and try again.",
        );
      } else
        toast.error(
          "Could not save. Refresh to check the latest queue and available space.",
        );
      await query.refetch();
      return null;
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  async function migrate() {
    if (!local) return;
    if (await save({ type: "migrate", tasks: local }))
      toast.success("Local tasks synced");
  }

  return {
    ...scope,
    show,
    tasks,
    save,
    local,
    localMode,
    migrate,
    pending,
    server,
    refresh: query.refetch,
    loading: query.isPending,
    available: !!server && (!!local || !!server.version),
  };
}
export type Queue = ReturnType<typeof useEditorialQueue>;
