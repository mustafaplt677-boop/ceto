import { and, desc, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { systemLogs } from "@/db/schema";
import { handle, pageParams, requireAdmin } from "@/lib/api";
import { LOG_CATEGORIES } from "@/lib/constants";
import { likePattern } from "@/lib/queries";
import type { LogRow, Paged } from "@/lib/types";

export const dynamic = "force-dynamic";

/** Read-only audit trail. There is intentionally no endpoint to edit or delete logs. */
export async function GET(request: Request) {
  return handle(async () => {
    await requireAdmin();
    const params = new URL(request.url).searchParams;
    const { page, pageSize, offset } = pageParams(params, 30);
    const conditions: (SQL | undefined)[] = [];

    const category = params.get("category");
    if (category && category in LOG_CATEGORIES) {
      conditions.push(eq(systemLogs.category, category));
    }

    const q = params.get("q")?.trim();
    if (q) {
      const pattern = likePattern(q.slice(0, 80));
      conditions.push(
        or(
          ilike(systemLogs.username, pattern),
          ilike(systemLogs.description, pattern),
          ilike(systemLogs.action, pattern),
        ),
      );
    }
    const where = conditions.length ? and(...conditions) : undefined;

    const [rows, countRows] = await Promise.all([
      db
        .select({
          id: systemLogs.id,
          createdAt: systemLogs.createdAt,
          userId: systemLogs.userId,
          username: systemLogs.username,
          actorRole: systemLogs.actorRole,
          category: systemLogs.category,
          action: systemLogs.action,
          description: systemLogs.description,
        })
        .from(systemLogs)
        .where(where)
        .orderBy(desc(systemLogs.createdAt), desc(systemLogs.id))
        .limit(pageSize)
        .offset(offset),
      db.select({ total: sql<number>`count(*)::int` }).from(systemLogs).where(where),
    ]);

    const data: Paged<LogRow> = {
      rows: rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
      total: countRows[0]?.total ?? 0,
      page,
      pageSize,
    };
    return data;
  });
}
