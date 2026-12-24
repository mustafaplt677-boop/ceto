import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { roundDistributions, rounds, tickets, transactions, users } from "@/db/schema";
import { handle, pageParams, requireAdmin } from "@/lib/api";
import { getSettings } from "@/lib/game";
import type {
  CashData,
  CashMovementRow,
  RoundOutcome,
  RoundPayout,
  RoundPayoutPlace,
} from "@/lib/types";

export const dynamic = "force-dynamic";

const lucky1User = alias(users, "lucky1_user");
const lucky2User = alias(users, "lucky2_user");
const lucky3User = alias(users, "lucky3_user");

const PLACE_ORDER: Record<RoundPayoutPlace, number> = { full: 0, lucky1: 1, lucky2: 2, lucky3: 3 };

function isPayoutPlace(place: string): place is RoundPayoutPlace {
  return place === "full" || place === "lucky1" || place === "lucky2" || place === "lucky3";
}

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
          distOutcome: roundDistributions.outcome,
          distPayouts: roundDistributions.payouts,
          distPayout: roundDistributions.winnerPayout,
          distHouse: roundDistributions.houseAmount,
          distCarry: roundDistributions.carryAmount,
          distPoolBefore: roundDistributions.poolBefore,
          distWinnerPct: roundDistributions.winnerPercentage,
          distHousePct: roundDistributions.housePercentage,
          distCarryPct: roundDistributions.carryPercentage,
          distNoWinnerHousePct: roundDistributions.noWinnerHousePercentage,
          distNoWinnerCarryPct: roundDistributions.noWinnerCarryPercentage,
          distLucky1Pct: roundDistributions.lucky1Percentage,
          distLucky2Pct: roundDistributions.lucky2Percentage,
          distLucky3Pct: roundDistributions.lucky3Percentage,
          distLucky1Payout: roundDistributions.lucky1Payout,
          distLucky2Payout: roundDistributions.lucky2Payout,
          distLucky3Payout: roundDistributions.lucky3Payout,
          distLucky1Cell: roundDistributions.lucky1Cell,
          distLucky2Cell: roundDistributions.lucky2Cell,
          distLucky3Cell: roundDistributions.lucky3Cell,
          distLucky1User: lucky1User.username,
          distLucky2User: lucky2User.username,
          distLucky3User: lucky3User.username,
        })
        .from(rounds)
        .leftJoin(users, eq(users.id, rounds.winnerUserId))
        .leftJoin(roundDistributions, eq(roundDistributions.roundId, rounds.id))
        .leftJoin(lucky1User, eq(lucky1User.id, roundDistributions.lucky1UserId))
        .leftJoin(lucky2User, eq(lucky2User.id, roundDistributions.lucky2UserId))
        .leftJoin(lucky3User, eq(lucky3User.id, roundDistributions.lucky3UserId))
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
      let outcome: RoundOutcome | null = null;
      if (hasDistribution) {
        // Prizes paid to players: full-hit payout + consolation (lucky 1/2/3) payouts.
        prize =
          (row.distPayout ?? 0) + (row.distLucky1Payout ?? 0) + (row.distLucky2Payout ?? 0) + (row.distLucky3Payout ?? 0);
        net = row.distHouse ?? 0;
        carry = row.distCarry ?? 0;
        poolBefore = row.distPoolBefore ?? 0;
        outcome = row.distOutcome;
      } else if (row.status !== "cancelled") {
        // Rounds drawn before the distribution algorithm (or before the backfill ran).
        prize = row.winnerUserId !== null ? row.prize : 0;
        net = sales - refunds - prize;
        outcome = row.status === "drawn" ? (row.winnerUserId !== null ? "winner" : "no_winner") : null;
      }

      const payouts: RoundPayout[] = [];
      const storedPayouts = row.distPayouts;
      for (const line of Array.isArray(storedPayouts) ? storedPayouts : []) {
        if (!line || !isPayoutPlace(String(line.place))) continue;
        payouts.push({
          place: line.place as RoundPayoutPlace,
          username: String(line.username),
          cell: Number(line.cell),
          amount: Number(line.amount),
        });
      }
      if (!payouts.length && hasDistribution) {
        const fallback: [RoundPayoutPlace, string | null, number | null, number][] = [
          [
            row.distOutcome === "winner" ? "full" : "lucky1",
            row.distOutcome === "winner" ? row.winner : row.distLucky1User,
            row.distOutcome === "winner" ? row.winningCell : row.distLucky1Cell,
            row.distOutcome === "winner" ? (row.distPayout ?? 0) : (row.distLucky1Payout ?? 0),
          ],
          ["lucky1", row.distLucky1User, row.distLucky1Cell, row.distLucky1Payout ?? 0],
          ["lucky2", row.distLucky2User, row.distLucky2Cell, row.distLucky2Payout ?? 0],
          ["lucky3", row.distLucky3User, row.distLucky3Cell, row.distLucky3Payout ?? 0],
        ];
        if (row.distOutcome === "consolation") {
          // First tuple already covers lucky1; keep the lucky2/lucky3 fallbacks.
          fallback.splice(1, 1);
        }
        for (const [place, username, cell, amount] of fallback) {
          if (username && cell !== null && amount > 0) {
            payouts.push({ place, username, cell, amount });
          }
        }
      }
      if (!payouts.length && row.status === "drawn" && row.winner && (!hasDistribution || row.distOutcome === "winner")) {
        const amount = hasDistribution ? (row.distPayout ?? 0) : row.prize;
        if (amount > 0) {
          payouts.push({ place: "full", username: row.winner, cell: row.winningCell ?? 0, amount });
        }
      }
      payouts.sort((a, b) => PLACE_ORDER[a.place] - PLACE_ORDER[b.place]);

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
        lucky1Percentage: row.distLucky1Pct ?? null,
        lucky2Percentage: row.distLucky2Pct ?? null,
        lucky3Percentage: row.distLucky3Pct ?? null,
        winningCell: row.winningCell,
        winner: outcome === "winner" ? (row.winner ?? null) : null,
        outcome,
        payouts,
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
