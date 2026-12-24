import { db } from "@/db";
import { systemLogs } from "@/db/schema";
import type { LogCategory } from "./constants";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Executor = typeof db | Tx;

export type LogInput = {
  userId?: number | null;
  username?: string | null;
  actorRole?: "admin" | "member" | "system" | "guest";
  category: LogCategory;
  action: string;
  description: string;
  meta?: Record<string, unknown>;
};

let skipLogsUntil = 0;

/** Writes an audit log entry. Never throws; logging must not break the main operation. */
export async function logEvent(input: LogInput, executor: Executor = db) {
  // While the database is unreachable every failed request tries to log its error, which
  // piles more failing queries onto an already saturated connection pool. Back off briefly.
  if (Date.now() < skipLogsUntil) {
    console.error("[system-log] skipped (db unavailable):", input.action, input.description.slice(0, 300));
    return;
  }
  try {
    await executor.insert(systemLogs).values({
      userId: input.userId ?? null,
      username: input.username ?? null,
      actorRole: input.actorRole ?? "system",
      category: input.category,
      action: input.action.slice(0, 80),
      description: input.description.slice(0, 1000),
      meta: input.meta ?? null,
    });
  } catch (error) {
    skipLogsUntil = Date.now() + 5_000;
    console.error("[system-log]", error);
  }
}
