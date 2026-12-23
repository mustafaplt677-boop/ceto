import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { roundDistributions, rounds, tickets, transactions, users } from "@/db/schema";
import { handle, pageParams, requireAdmin } from "@/lib/api";
import { getSettings } from "@/lib/game";
import type { CashData, CashMovementRow } from "@/lib/types";

export const dynamic = "force-dynamic";

/**
 * Kasa (house) account: every square purchase is income; refunds, prizes and the share moved
 * into the prize pool are outflows. Kasa balance = sales - refunds - prizes - prize pool, so
 * the house share, the prize pool and the paid prizes stay separately tracked. Per-round rows
 * read the immutable round_distributions record written when the round was drawn; legacy
 * rounds (drawn before the distribution algorithm) fall back to fixed-prize accounting.
 */
export async function GET(request: Request) {
  return handle(async () => {
    await requireAdmin();
    const params = new URL(request.url).searchParams;
    const { page, pageSize, offset } = pageParams(params, 25);

    const [totalsRows, countRows, rows, totalRows, openRows, config] = await Promise.all([
      db
        .select({
          totalSales: sql<number>`coalesce(sum(-${transactions.amount}) filter (where ${transactions.type} = 'purchase'), 0)::int`,
          totalRefunds: sql<number>`coalesce(sum(${transactions.amount}) filter (where ${transactions.type} = 'refund'), 0)::int`,
          totalPrizes: sql<number>`coalesce(sum(${transactions.amount}) filter (where ${transactions.type} = 'prize'), 0)::int`,
        })
        .from(transactions),
      db
        .select({
          totalRounds: sql<number>`(count(*) filter (where ${rounds.status} <> 'open'))::int`,
          lostRounds: sql<number>`(count(*) filter (where ${rounds.status} = 'drawn' and ${rounds.winnerUserId} is null))::int`,
          paidRounds: sql<number>`(count(*) filter (where ${rounds.winnerUserId} is not null))::int`,
          cancelledRounds: sql<number>`(count(*) filter (where ${rounds.status} = 'cancelled'))::int`,
        })
        .from(rounds),
      db
        .select({
          id: rounds.id,
          status: rounds.status,
          soldCount: rounds.soldCount,
          winningCell: rounds.winningCell,
          prize: rounds.prize,
          winnerUserId: rounds.winnerUserId,
          winner: users.username,
          drawnAt: rounds.drawnAt,
          cancelledAt: rounds.cancelledAt,
          endsAt: rounds.endsAt,
          distBasis: roundDistributions.basis,
          distPayout: roundDistributions.winnerPayout,
          distHouse: roundDistributions.houseAmount,
          distCarry: roundDistributions.carryAmount,
          distPoolBefore: roundDistributions.poolBefore,
          distWinnerPct: roundDistributions.winnerPercentage,
          distHousePct: roundDistributions.housePercentage,
          distCarryPct: roundDistributions.carryPercentage,
          distNoWinnerHousePct: roundDistributions.noWinnerHousePercentage,
          distNoWinnerCarryPct: roundDistributions.noWinnerCarryPercentage,
          distLucky1Payout: roundDistributions.lucky1Payout,
          distLucky2Payout: roundDistributions.lucky2Payout,
          distLucky3Payout: roundDistributions.lucky3Payout,
        })
        .from(rounds)
        .leftJoin(users, eq(users.id, rounds.winnerUserId))
        .leftJoin(roundDistributions, eq(roundDistributions.roundId, rounds.id))
        .where(ne(rounds.status, "open"))
        .orderBy(desc(rounds.id))
        .limit(pageSize)
        .offset(offset),
      db.select({ total: sql<number>`count(*)::int` }).from(rounds).where(ne(rounds.status, "open")),
      db
        .select({ id: rounds.id, soldCount: rounds.soldCount })
        .from(rounds)
        .where(eq(rounds.status, "open"))
        .orderBy(desc(rounds.id))
        .limit(1),
      getSettings(),
    ]);

    const ids = rows.map((row) => row.id);
    let salesRows: { roundId: number; total: number }[] = [];
    let refundRows: { roundId: number | null; total: number }[] = [];
    if (ids.length) {
      [salesRows, refundRows] = await Promise.all([
        db
          .select({ roundId: tickets.roundId, total: sql<number>`coalesce(sum(${tickets.price}), 0)::int` })
          .from(tickets)
          .where(inArray(tickets.roundId, ids))
          .groupBy(tickets.roundId),
        db
          .select({ roundId: transactions.roundId, total: sql<number>`coalesce(sum(${transactions.amount}), 0)::int` })
          .from(transactions)
          .where(and(inArray(transactions.roundId, ids), eq(transactions.type, "refund")))
          .groupBy(transactions.roundId),
      ]);
    }
    const salesByRound = new Map<number | null, number>(salesRows.map((row) => [row.roundId, row.total]));
    const refundsByRound = new Map<number | null, number>(refundRows.map((row) => [row.roundId, row.total]));

    const movements: CashMovementRow[] = rows.map((row) => {
      const sales = salesByRound.get(row.id) ?? 0;
      const refunds = refundsByRound.get(row.id) ?? 0;
      const hasDistribution = row.distBasis !== null;
      let prize = 0;
      let net = 0;
      let carry = 0;
      let poolBefore = 0;
      if (hasDistribution) {
        // Prizes paid to players: full-hit payout + consolation (lucky 1/2/3) payouts.
        prize =
          (row.distPayout ?? 0) + (row.distLucky1Payout ?? 0) + (row.distLucky2Payout ?? 0) + (row.distLucky3Payout ?? 0);
        net = row.distHouse ?? 0;
        carry = row.distCarry ?? 0;
        poolBefore = row.distPoolBefore ?? 0;
      } else if (row.status !== "cancelled") {
        // Rounds drawn before the distribution algorithm (or before the backfill ran).
        prize = row.winnerUserId !== null ? row.prize : 0;
        net = sales - refunds - prize;
      }
      return {
        roundId: row.id,
        status: row.status,
        soldCount: row.soldCount,
        sales,
        refunds,
        prize,
        net,
        carry,
        poolBefore,
        algorithmic: row.distBasis === "algorithm",
        winnerPercentage: row.distWinnerPct ?? null,
        housePercentage: row.distHousePct ?? null,
        carryPercentage: row.distCarryPct ?? null,
        noWinnerHousePercentage: row.distNoWinnerHousePct ?? null,
        noWinnerCarryPercentage: row.distNoWinnerCarryPct ?? null,
        winningCell: row.winningCell,
        winner: row.winnerUserId !== null ? (row.winner ?? null) : null,
        endedAt: (row.drawnAt ?? row.cancelledAt ?? row.endsAt).toISOString(),
      };
    });

    const totals = totalsRows[0];
    const counts = countRows[0];
    const open = openRows[0];
    let openSalesTotal = 0;
    if (open) {
      const [openRow] = await db
        .select({ total: sql<number>`coalesce(sum(${tickets.price}), 0)::int` })
        .from(tickets)
        .where(eq(tickets.roundId, open.id));
      openSalesTotal = openRow?.total ?? 0;
    }
    const totalSales = totals?.totalSales ?? 0;
    const totalRefunds = totals?.totalRefunds ?? 0;
    const totalPrizes = totals?.totalPrizes ?? 0;
    const prizePool = config.prizePool;

    const data: CashData = {
      rows: movements,
      total: totalRows[0]?.total ?? 0,
      page,
      pageSize,
      summary: {
        balance: totalSales - totalRefunds - totalPrizes - prizePool,
        totalSales,
        totalRefunds,
        totalPrizes,
        prizePool,
        totalRounds: counts?.totalRounds ?? 0,
        lostRounds: counts?.lostRounds ?? 0,
        paidRounds: counts?.paidRounds ?? 0,
        cancelledRounds: counts?.cancelledRounds ?? 0,
        openRound: open ? { id: open.id, soldCount: open.soldCount, sales: openSalesTotal } : null,
      },
    };
    return data;
  });
}
