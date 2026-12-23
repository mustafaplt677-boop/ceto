import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { rounds, transactions, users } from "@/db/schema";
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
import type { GameStateResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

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
    const [winners, participants, joined] = await Promise.all([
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
        .where(isNotNull(rounds.winnerUserId))
        .orderBy(desc(rounds.id))
        .limit(6),
      round ? countParticipants(round.id) : Promise.resolve(0),
      round && me && me.role === "member" ? hasJoined(round.id, me.id) : Promise.resolve(false),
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

    const cancelled = cancelledRows[0];
    // Open rounds show the payout they would pay if drawn right now; drawn rounds carry the
    // actual payout stored in rounds.prize (per-user payout for the displayed winner).
    const prize =
      round && round.status === "open" && round.winnerPercentage !== null
        ? projectedPrize(round.soldCount * round.price, round.poolBefore ?? 0, round.winnerPercentage)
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
            winner: winnerName,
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
