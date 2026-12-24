import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { rounds } from "@/db/schema";
import { handle, positiveInt, requireAdmin } from "@/lib/api";
import { ApiError } from "@/lib/errors";
import { selectRoundsWithWinner, toRoundRow } from "@/lib/queries";
import type { RoundDetail } from "@/lib/types";

export const dynamic = "force-dynamic";

function resultRows<T>(raw: unknown): T[] {
  if (Array.isArray(raw)) return raw as T[];
  return ((raw as { rows?: T[] }).rows ?? []) as T[];
}

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    await requireAdmin();
    const id = positiveInt((await context.params).id);
    if (!id) throw new ApiError(404, "El bulunamadı.");

    const [found] = await selectRoundsWithWinner().where(eq(rounds.id, id));
    if (!found) throw new ApiError(404, "El bulunamadı.");

    // Squares live in the single-row `cells` array; legacy rows fall back to `cell`.
    const cellsRaw: unknown = await db.execute(sql`
      select distinct c.cell::int as cell, t.user_id::int as "userId", u.username as username, u.full_name as "fullName"
        from public.tickets t
        join public.users u on u.id = t.user_id
        cross join lateral unnest(case when cardinality(t.cells) > 0 then t.cells else array[t.cell] end) as c(cell)
       where t.round_id = ${id} and c.cell is not null
       order by cell
    `);
    const spendRaw: unknown = await db.execute(sql`
      select t.user_id::int as "userId", coalesce(sum(t.price), 0)::int as spent
        from public.tickets t
       where t.round_id = ${id}
       group by t.user_id
    `);
    const spendByUser = new Map(
      resultRows<{ userId: number; spent: number }>(spendRaw).map((row) => [Number(row.userId), Number(row.spent)]),
    );

    const buyers = new Map<number, RoundDetail["buyers"][number]>();
    for (const row of resultRows<{ userId: number; username: string; fullName: string; cell: number }>(cellsRaw)) {
      const userId = Number(row.userId);
      const buyer = buyers.get(userId) ?? {
        userId,
        username: String(row.username),
        fullName: String(row.fullName),
        cells: [],
        spent: spendByUser.get(userId) ?? 0,
      };
      const cell = Number(row.cell);
      if (!buyer.cells.includes(cell)) buyer.cells.push(cell);
      buyers.set(userId, buyer);
    }

    const detail: RoundDetail = {
      round: toRoundRow(found.round, found.winner),
      buyers: [...buyers.values()].sort((a, b) => b.cells.length - a.cells.length),
    };
    return detail;
  });
}
