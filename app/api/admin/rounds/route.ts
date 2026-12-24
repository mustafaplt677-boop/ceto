import { and, desc, eq, gt, isNotNull, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { rounds } from "@/db/schema";
import { handle, pageParams, positiveInt, requireAdmin } from "@/lib/api";
import { syncRounds } from "@/lib/game";
import { selectRoundsWithWinner, toRoundRow } from "@/lib/queries";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(async () => {
    await requireAdmin();
    await syncRounds();
    const params = new URL(request.url).searchParams;
    const { page, pageSize, offset } = pageParams(params);

    const conditions: SQL[] = [];
    const q = params.get("q")?.trim();
    if (q) conditions.push(eq(rounds.id, Math.min(positiveInt(q) ?? 0, 2_000_000_000)));
    const filter = params.get("filter");
    if (filter === "sold") conditions.push(gt(rounds.soldCount, 0));
    if (filter === "winner") conditions.push(isNotNull(rounds.winnerUserId));
    const where = conditions.length ? and(...conditions) : undefined;

    const [rows, [{ total }]] = await Promise.all([
      selectRoundsWithWinner().where(where).orderBy(desc(rounds.id)).limit(pageSize).offset(offset),
      db.select({ total: sql<number>`count(*)::int` }).from(rounds).where(where),
    ]);

    return { rows: rows.map((r) => toRoundRow(r.round, r.winner)), total, page, pageSize };
  });
}
