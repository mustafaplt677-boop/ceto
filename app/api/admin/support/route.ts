import { and, desc, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { supportThreads, users } from "@/db/schema";
import { handle, pageParams, requireAdmin } from "@/lib/api";
import type { SupportStatus } from "@/lib/constants";
import { likePattern } from "@/lib/queries";
import type { SupportListResponse, SupportThreadRow } from "@/lib/types";

export const dynamic = "force-dynamic";

const STATUSES: SupportStatus[] = ["open", "answered", "closed"];

/** Admin support thread list. `?summary=1` returns only the total unread count. */
export async function GET(request: Request) {
  return handle(async () => {
    await requireAdmin();
    const params = new URL(request.url).searchParams;

    if (params.get("summary") === "1") {
      const [row] = await db
        .select({ unread: sql<number>`coalesce(sum(${supportThreads.adminUnread}), 0)::int` })
        .from(supportThreads);
      return { unread: row?.unread ?? 0 };
    }

    const { page, pageSize, offset } = pageParams(params, 30);
    const conditions: (SQL | undefined)[] = [];

    const status = params.get("status");
    if (status && STATUSES.includes(status as SupportStatus)) {
      conditions.push(eq(supportThreads.status, status as SupportStatus));
    }

    const q = params.get("q")?.trim();
    if (q) {
      const pattern = likePattern(q.slice(0, 60));
      conditions.push(or(ilike(supportThreads.subject, pattern), ilike(users.username, pattern)));
    }
    const where = conditions.length ? and(...conditions) : undefined;

    const [rows, countRows, grouped, unreadRows] = await Promise.all([
      db
        .select({
          id: supportThreads.id,
          userId: supportThreads.userId,
          username: users.username,
          subject: supportThreads.subject,
          status: supportThreads.status,
          adminUnread: supportThreads.adminUnread,
          userUnread: supportThreads.userUnread,
          lastMessageAt: supportThreads.lastMessageAt,
          createdAt: supportThreads.createdAt,
          lastMessage: sql<string | null>`(select m.body from support_messages m where m.thread_id = support_threads.id order by m.id desc limit 1)`,
        })
        .from(supportThreads)
        .innerJoin(users, eq(users.id, supportThreads.userId))
        .where(where)
        .orderBy(desc(supportThreads.lastMessageAt), desc(supportThreads.id))
        .limit(pageSize)
        .offset(offset),
      db
        .select({ total: sql<number>`count(*)::int` })
        .from(supportThreads)
        .innerJoin(users, eq(users.id, supportThreads.userId))
        .where(where),
      db
        .select({ status: supportThreads.status, count: sql<number>`count(*)::int` })
        .from(supportThreads)
        .groupBy(supportThreads.status),
      db
        .select({ unread: sql<number>`coalesce(sum(${supportThreads.adminUnread}), 0)::int` })
        .from(supportThreads),
    ]);

    const counts: Record<SupportStatus, number> = { open: 0, answered: 0, closed: 0 };
    for (const row of grouped) counts[row.status] = row.count;

    const data: SupportListResponse = {
      rows: rows.map(
        (row): SupportThreadRow => ({
          ...row,
          lastMessageAt: row.lastMessageAt.toISOString(),
          createdAt: row.createdAt.toISOString(),
        }),
      ),
      total: countRows[0]?.total ?? 0,
      page,
      pageSize,
      counts,
      unread: unreadRows[0]?.unread ?? 0,
    };
    return data;
  });
}
