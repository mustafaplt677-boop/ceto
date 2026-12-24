import { sql } from "drizzle-orm";
import { db } from "@/db";

export function resultRows<T>(raw: unknown): T[] {
  if (Array.isArray(raw)) return raw as T[];
  return ((raw as { rows?: T[] }).rows ?? []) as T[];
}

function postgresErrorInfo(error: unknown) {
  const codes: string[] = [];
  const messages: string[] = [];
  const seen = new Set<unknown>();
  const visit = (value: unknown, depth: number) => {
    if (!value || typeof value !== "object" || depth > 3 || seen.has(value)) return;
    seen.add(value);
    const record = value as { code?: unknown; message?: unknown; cause?: unknown; errors?: unknown };
    if (typeof record.code === "string") codes.push(record.code);
    if (typeof record.message === "string" && record.message) messages.push(record.message);
    if (Array.isArray(record.errors)) for (const item of record.errors) visit(item, depth + 1);
    visit(record.cause, depth + 1);
  };
  visit(error, 0);
  return { codes, text: messages.join(" | ") };
}

/** Missing chat table/column means the chat migration has not been applied yet. */
export function isChatSetupError(error: unknown) {
  const { codes, text } = postgresErrorInfo(error);
  return (
    codes.includes("42P01") ||
    codes.includes("42703") ||
    /relation "chat_[a-z_]+" does not exist|column .* does not exist/i.test(text)
  );
}

/** Marks the member as recently online; writes at most once per 20 seconds per user. */
export async function touchChatPresence(userId: number) {
  await db.execute(sql`
    insert into public.chat_presence (user_id, last_seen_at)
    values (${userId}, now())
    on conflict (user_id) do update
      set last_seen_at = excluded.last_seen_at
      where public.chat_presence.last_seen_at < now() - interval '20 seconds'
  `);
}
