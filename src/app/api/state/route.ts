import { and, desc, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { roundDistributions, rounds, transactions, users } from "@/db/schema";
import { handle } from "@/lib/api";
import { getSessionUser } from "@/lib/auth";
import {
  countParticipants,
  getActiveInfoRules,
  getLatestRound,
  getSettings,
  hasJoined,
  roundCapacityFor,
  syncRounds,
} from "@/lib/game";
import { projectedPrize } from "@/lib/distribution";
import type {
  GameStateResponse,
  RoundOutcome,
  RoundPayout,
  RoundPayoutPlace,
} from "@/lib/types";

export const dynamic = "force-dynamic";

type DistributionRow = {
  outcome: "winner" | "no_winner" | "consolation";
  payouts: { userId: number; username: string; cell: number; place: string; amount: number }[] | null;
  lucky1UserId: number | null;
  lucky1Cell: number | null;
  lucky1Payout: number;
  lucky2UserId: number | null;
  lucky2Cell: number | null;
  lucky2Payout: number;
  lucky3UserId: number | null;
  lucky3Cell: number | null;
  lucky3Payout: number;
};

const PLACE_ORDER: Record<RoundPayoutPlace, number> = { full: 0, lucky1: 1, lucky2: 2, lucky3: 3 };

function isPayoutPlace(place: string): place is RoundPayoutPlace {
  return place === "full" || place === "lucky1" || place === "lucky2" || place === "lucky3";
}

function resultRows<T>(raw: unknown): T[] {
  if (Array.isArray(raw)) return raw as T[];
  return ((raw as { rows?: T[] }).rows ?? []) as T[];
}

/**
 * Live game state, polled by the board. `round` and `since` let the client fetch only the
 * squares sold after the last one it has seen.
 */
export async function GET(request: Request) {
  return handle(async () => {
    const params = new URL(request.url).searchParams;
    const knownRound = Number(params.get("round")) || 0;
    const since = Number(params.get("since")) || 0;

    // Engine hiccups (lock contention, a cancelled tick) must not take the state feed down;
    // the next poll or the ticker retries, and reads below still report the current round.
    // The session lookup runs alongside the (throttled) engine sync to save a round trip.
    const [me] = await Promise.all([
      getSessionUser(),
      syncRounds().catch((error) => {
        console.error("[state] syncRounds failed:", error);
      }),
    ]);
    const [config, round, rules, cancelledRows] = await Promise.all([
      getSettings(),
      getLatestRound(),
      getActiveInfoRules(),
      db
        .select({ id: rounds.id, cancelledAt: rounds.cancelledAt, minParticipants: rounds.minParticipants })
        .from(rounds)
        .where(eq(rounds.status, "cancelled"))
        .orderBy(desc(rounds.id))
        .limit(1),
    ]);
    const full = !round || round.id !== knownRound;

    // One ticket row holds all squares of a player (`cells`), legacy rows keep `cell`.
    // `since` is the ticket version cursor, so only changed rows are sent on incremental polls.
    // Rows and the cursor are read in one statement so a purchase committing between two
    // queries can never be skipped by a cursor that already passed its version.
    type TicketFeed = { tickets: [number, number, string][] | null; cursor: string | number | null };
    const feed = round
      ? resultRows<TicketFeed>(
          await db.execute(sql`
            select
              coalesce(
                json_agg(json_build_array(t.id, c.cell, u.username) order by t.id, c.cell)
                  filter (where t.id is not null),
                '[]'::json
              ) as tickets,
              (select coalesce(max(version), 0)::bigint from public.tickets where round_id = ${round.id}) as cursor
            from public.tickets t
            join public.users u on u.id = t.user_id
            cross join lateral unnest(case when cardinality(t.cells) > 0 then t.cells else array[t.cell] end) as c(cell)
            where t.round_id = ${round.id}
              and c.cell is not null
              ${full ? sql`` : sql`and t.version > ${since}`}
          `),
        )[0]
      : undefined;
    const sold: [number, number, string][] = (feed?.tickets ?? []).map(([id, cell, username]) => [
      Number(id),
      Number(cell),
      String(username),
    ]);
    const maxVersion = Number(feed?.cursor ?? 0);
    const ticketCursor = round ? (full ? maxVersion : Math.max(since, maxVersion)) : since;
    const distributionQuery: Promise<DistributionRow | null> =
      round?.status === "drawn"
        ? db
            .select({
              outcome: roundDistributions.outcome,
              payouts: roundDistributions.payouts,
              lucky1UserId: roundDistributions.lucky1UserId,
              lucky1Cell: roundDistributions.lucky1Cell,
              lucky1Payout: roundDistributions.lucky1Payout,
              lucky2UserId: roundDistributions.lucky2UserId,
              lucky2Cell: roundDistributions.lucky2Cell,
              lucky2Payout: roundDistributions.lucky2Payout,
              lucky3UserId: roundDistributions.lucky3UserId,
              lucky3Cell: roundDistributions.lucky3Cell,
              lucky3Payout: roundDistributions.lucky3Payout,
            })
            .from(roundDistributions)
            .where(eq(roundDistributions.roundId, round.id))
            .limit(1)
            .then((rows) => rows[0] ?? null)
        : Promise.resolve(null);
    const [winners, participants, joined, distribution] = await Promise.all([
      db
        .select({
          roundId: rounds.id,
          cell: rounds.winningCell,
          username: users.username,
          prize: rounds.prize,
          drawnAt: rounds.drawnAt,
        })
        .from(rounds)
        .innerJoin(users, eq(users.id, rounds.winnerUserId))
        .leftJoin(roundDistributions, eq(roundDistributions.roundId, rounds.id))
        .where(
          and(
            isNotNull(rounds.winnerUserId),
            or(eq(roundDistributions.outcome, "winner"), isNull(roundDistributions.id)),
          ),
        )
        .orderBy(desc(rounds.id))
        .limit(6),
      round ? countParticipants(round.id) : Promise.resolve(0),
      round && me && me.role === "member" ? hasJoined(round.id, me.id) : Promise.resolve(false),
      distributionQuery,
    ]);

    let winnerName: string | null = null;
    let winnerPrize: number | null = null;
    if (round?.winnerUserId) {
      const [winner] = await db
        .select({ username: users.username })
        .from(users)
        .where(eq(users.id, round.winnerUserId));
      winnerName = winner?.username ?? null;
      if (round.status === "drawn") {
        // Multi-prize rounds: show the primary winner's own payout (rounds.prize is the total).
        const [payout] = await db
          .select({ total: sql<number>`coalesce(sum(${transactions.amount}), 0)::int` })
          .from(transactions)
          .where(
            and(
              eq(transactions.roundId, round.id),
              eq(transactions.userId, round.winnerUserId),
              eq(transactions.type, "prize"),
            ),
          );
        winnerPrize = payout?.total ?? null;
      }
    }

    const outcome: RoundOutcome | null =
      round?.status === "drawn"
        ? (distribution?.outcome ?? (round.winnerUserId ? "winner" : "no_winner"))
        : null;

    let payouts: RoundPayout[] = [];
    if (round?.status === "drawn") {
      const lines: RoundPayout[] = [];
      const storedPayouts = distribution?.payouts;
      for (const line of Array.isArray(storedPayouts) ? storedPayouts : []) {
        if (!line || !isPayoutPlace(String(line.place))) continue;
        lines.push({
          place: line.place as RoundPayoutPlace,
          username: String(line.username),
          cell: Number(line.cell),
          amount: Number(line.amount),
        });
      }
      payouts = lines.sort((a, b) => PLACE_ORDER[a.place] - PLACE_ORDER[b.place]);

      if (!payouts.length && distribution) {
        const lucky: [RoundPayoutPlace, number | null, number | null, number][] = [
          ["lucky1", distribution.lucky1UserId, distribution.lucky1Cell, distribution.lucky1Payout],
          ["lucky2", distribution.lucky2UserId, distribution.lucky2Cell, distribution.lucky2Payout],
          ["lucky3", distribution.lucky3UserId, distribution.lucky3Cell, distribution.lucky3Payout],
        ];
        const ids = lucky.map(([, userId]) => userId).filter((id): id is number => id !== null);
        if (ids.length) {
          const nameRows = await db
            .select({ id: users.id, username: users.username })
            .from(users)
            .where(inArray(users.id, ids));
          const names = new Map(nameRows.map((row) => [row.id, row.username]));
          for (const [place, userId, cell, amount] of lucky) {
            if (userId !== null && cell !== null && amount > 0) {
              payouts.push({ place, username: names.get(userId) ?? "Oyuncu", cell, amount });
            }
          }
        }
      }

      if (!payouts.length && outcome === "winner" && winnerName) {
        const amount = winnerPrize ?? round.prize;
        if (amount > 0) {
          payouts.push({ place: "full", username: winnerName, cell: round.winningCell ?? 0, amount });
        }
      }
    }

    const cancelled = cancelledRows[0];
    // Open rounds show the payout they would pay if drawn right now; drawn rounds carry the
    // actual payout stored in rounds.prize (per-user payout for the displayed winner).
    // Consolation rounds show the total distributed to lucky players.
    const prize =
      round && round.status === "open" && round.winnerPercentage !== null
        ? projectedPrize(round.soldCount * round.price, round.poolBefore ?? 0, round.winnerPercentage)
        : outcome === "consolation"
          ? (round?.prize ?? 0)
          : (winnerPrize ?? round?.prize ?? 0);
    const capacity = round
      ? Math.max(round.capacity ?? 0, roundCapacityFor(round, participants))
      : 0;
    const state: GameStateResponse = {
      now: Date.now(),
      running: config.roundsRunning,
      maintenance: { active: config.maintenanceMode, message: config.maintenanceMessage },
      assistant: { voice: config.assistantVoice, hidden: config.assistantHidden },
      infoUrl: config.infoUrl,
      rules: rules.map((rule) => rule.text),
      round: round
        ? {
            id: round.id,
            status: round.status,
            startedAt: round.startedAt.getTime(),
            selectionEndsAt: round.selectionEndsAt.getTime(),
            drawAt: round.drawAt.getTime(),
            endsAt: round.endsAt.getTime(),
            price: round.price,
            prize,
            capacity,
            maxBoxesPerPlayer: round.maxBoxesPerPlayer,
            soldCount: round.soldCount,
            winningCell: round.winningCell,
            winner: outcome === "winner" ? winnerName : null,
            outcome,
            payouts,
            participants,
            minParticipants: round.minParticipants,
            purchaseOpen: round.purchaseOpenedAt !== null,
            extraJoinEndsAt: round.extraJoinEndsAt ? round.extraJoinEndsAt.getTime() : null,
            autoBoxesDistributed: round.boxesDistributedAt !== null,
            allowFreeBoxSelection: round.allowFreeBoxSelection ?? true,
            joined,
          }
        : null,
      full,
      tickets: sold,
      ticketCursor,
      winners: winners.map((w) => ({
        roundId: w.roundId,
        cell: w.cell ?? 0,
        username: w.username,
        prize: w.prize,
        at: w.drawnAt?.getTime() ?? 0,
      })),
      lastCancelled:
        cancelled?.cancelledAt
          ? {
              roundId: cancelled.id,
              at: cancelled.cancelledAt.getTime(),
              minParticipants: cancelled.minParticipants,
            }
          : null,
      me,
    };
    return state;
  });
}
