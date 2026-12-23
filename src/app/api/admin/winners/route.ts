import { and, desc, eq, gte, ilike, lte, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { rounds, users } from "@/db/schema";
import { handle, pageParams, requireAdmin } from "@/lib/api";
import { likePattern } from "@/lib/queries";
import type { Paged, WinnerRow } from "@/lib/types";

export const dynamic = "force-dynamic";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function turkeyDate(value: string | null, time: string) {
  if (!value || !DATE_RE.test(value)) return null;
  const date = new Date(`${value}T${time}+03:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Winner history with search (username or round id) and date range filters. */
export async function GET(request: Request) {
  return handle(async () => {
    await requireAdmin();
    const params = new URL(request.url).searchParams;
    const { page, pageSize, offset } = pageParams(params, 25);
    const conditions: (SQL | undefined)[] = [sql`${rounds.winnerUserId} is not null`];

    const from = turkeyDate(params.get("from"), "00:00:00.000");
    const to = turkeyDate(params.get("to"), "23:59:59.999");
    if (from) conditions.push(gte(sql`coalesce(${rounds.drawnAt}, ${rounds.endsAt})`, from));
    if (to) conditions.push(lte(sql`coalesce(${rounds.drawnAt}, ${rounds.endsAt})`, to));

    const q = params.get("q")?.trim();
    if (q) {
      const pattern = likePattern(q.slice(0, 60));
      if (/^\d+$/.test(q)) {
        conditions.push(or(eq(rounds.id, Number(q)), ilike(users.username, pattern)));
      } else {
        conditions.push(or(ilike(users.username, pattern), ilike(users.fullName, pattern)));
      }
    }
    const where = and(...conditions);

    const [rows, countRows] = await Promise.all([
      db
        .select({
          roundId: rounds.id,
          userId: users.id,
          username: users.username,
          winningCell: rounds.winningCell,
          prize: sql<number>`coalesce((select sum(tx.amount) from transactions tx where tx.round_id = ${rounds.id} and tx.user_id = ${rounds.winnerUserId} and tx.type = 'prize'), ${rounds.prize})::int`,
          drawnAt: rounds.drawnAt,
          endsAt: rounds.endsAt,
        })
        .from(rounds)
        .innerJoin(users, eq(users.id, rounds.winnerUserId))
        .where(where)
        .orderBy(desc(rounds.drawnAt), desc(rounds.id))
        .limit(pageSize)
        .offset(offset),
      db
        .select({ total: sql<number>`count(*)::int` })
        .from(rounds)
        .innerJoin(users, eq(users.id, rounds.winnerUserId))
        .where(where),
    ]);

    const data: Paged<WinnerRow> = {
      rows: rows.map((row) => ({
        roundId: row.roundId,
        userId: row.userId,
        username: row.username,
        winningCell: row.winningCell ?? 0,
        prize: row.prize,
        drawnAt: (row.drawnAt ?? row.endsAt).toISOString(),
      })),
      total: countRows[0]?.total ?? 0,
      page,
      pageSize,
    };
    return data;
  });
}
