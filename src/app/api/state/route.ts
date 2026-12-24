import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { roundDistributions, transactions, users } from "@/db/schema";
import { handle } from "@/lib/api";
import { cleanNickname, normalizeAvatar } from "@/lib/avatars";
import { getSessionUser } from "@/lib/auth";
import { getLatestRound, getSettings, roundCapacityFor, syncRounds } from "@/lib/game";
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

type FeedRow = {
  rules: { id: number; text: string }[] | null;
  cancelled: { id: number; cancelledAt: number | null; minParticipants: number } | null;
  tickets: [number, number, string][] | null;
  cursor: string | number | null;
  winners: {
    roundId: number;
    cell: number | null;
    username: string;
    nickname: string | null;
    avatar: string | null;
    prize: number;
    place: string | null;
    at: number | null;
  }[] | null;
  participants: number | null;
  joined: boolean | null;
  todayTotal: string | number | null;
};

const PLACE_ORDER: Record<RoundPayoutPlace, number> = { full: 0, lucky1: 1, lucky2: 2, lucky3: 3 };

function isPayoutPlace(place: unknown): place is RoundPayoutPlace {
  return place === "full" || place === "lucky1" || place === "lucky2" || place === "lucky3";
}

function payoutPlace(value: unknown): RoundPayoutPlace {
  return isPayoutPlace(value) ? value : "full";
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
    const [me, synced] = await Promise.all([
      getSessionUser(),
      syncRounds().catch((error) => {
        console.error("[state] syncRounds failed:", error);
        return null;
      }),
    ]);
    const [config, round] = synced
      ? ([synced.config, synced.round] as const)
      : await Promise.all([getSettings(), getLatestRound()]);
    const full = !round || round.id !== knownRound;
    const roundId = round?.id ?? null;
    const meId = me && me.role === "member" ? me.id : null;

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

    // Turkey has no DST, so the local day starts 3 hours before UTC midnight.
    const turkeyNow = new Date(Date.now() + 3 * 3_600_000);
    const todayStart = new Date(
      Date.UTC(turkeyNow.getUTCFullYear(), turkeyNow.getUTCMonth(), turkeyNow.getUTCDate()) - 3 * 3_600_000,
    );

    // One read for the items every poll needs. Tickets use the ticket version cursor, so an
    // incremental poll only ships changed rows, and squaring/locking happens in one index scan.
    // Payout lines expand round_distributions.payouts (with a legacy fallback) so consolation
    // prizes appear next to full-hit winners in the "Son Kazananlar" feed.
    const [feedRaw, distribution] = await Promise.all([
      db.execute(sql`
        with recent_rounds as (
          select *
            from public.rounds
           where status = 'drawn'
           order by id desc
           limit 200
        ),
        payout_rows as (
          select
            r.id as round_id,
            coalesce(nullif(p_element->>'userId', '')::int, r.winner_user_id) as user_id,
            coalesce(nullif(p_element->>'username', ''), u.username) as username,
            to_jsonb(u)->>'nickname' as nickname,
            coalesce(to_jsonb(u)->>'avatar', 'bay') as avatar,
            coalesce(nullif(p_element->>'cell', '')::int, 0) as cell,
            coalesce(nullif(p_element->>'amount', '')::int, 0) as prize,
            coalesce(nullif(p_element->>'place', ''), 'full') as place,
            r.drawn_at,
            r.ends_at
          from recent_rounds r
          join public.round_distributions rd on rd.round_id = r.id
          cross join lateral jsonb_array_elements(
            case when jsonb_typeof(rd.payouts) = 'array' then rd.payouts else '[]'::jsonb end
          ) as p_element
          left join public.users u on u.id = coalesce(nullif(p_element->>'userId', '')::int, r.winner_user_id)
          where jsonb_array_length(
            case when jsonb_typeof(rd.payouts) = 'array' then rd.payouts else '[]'::jsonb end
          ) > 0

          union all

          select
            r.id,
            fb.user_id,
            u.username,
            to_jsonb(u)->>'nickname',
            coalesce(to_jsonb(u)->>'avatar', 'bay'),
            fb.cell,
            fb.amount,
            fb.place,
            r.drawn_at,
            r.ends_at
          from recent_rounds r
          left join public.round_distributions rd on rd.round_id = r.id
          cross join lateral (
            values
              (
                (case when rd.outcome = 'consolation' then 'lucky1' else 'full' end)::text,
                case when rd.outcome = 'consolation' then rd.lucky1_user_id else r.winner_user_id end,
                case when rd.outcome = 'consolation' then rd.lucky1_cell else coalesce(r.winning_cell, 0) end,
                case when rd.outcome = 'consolation' then rd.lucky1_payout else coalesce(nullif(rd.winner_payout, 0), r.prize, 0) end
              ),
              ('lucky2'::text, rd.lucky2_user_id, rd.lucky2_cell, rd.lucky2_payout),
              ('lucky3'::text, rd.lucky3_user_id, rd.lucky3_cell, rd.lucky3_payout)
          ) as fb(place, user_id, cell, amount)
          join public.users u on u.id = fb.user_id
          where fb.user_id is not null
            and fb.amount > 0
            and (
              rd.id is null
              or rd.payouts is null
              or jsonb_array_length(
                case when jsonb_typeof(rd.payouts) = 'array' then rd.payouts else '[]'::jsonb end
              ) = 0
            )
        )
        select
          (select coalesce(json_agg(json_build_object('id', r.id, 'text', r.text) order by r.sort_order, r.id), '[]'::json)
             from public.info_rules r
            where r.is_active = true) as rules,
          (select json_build_object(
              'id', rn.id,
              'cancelledAt', (extract(epoch from rn.cancelled_at) * 1000)::bigint,
              'minParticipants', rn.min_participants
            )
             from public.rounds rn
            where rn.status = 'cancelled'
            order by rn.id desc
            limit 1) as cancelled,
          (select coalesce(
              json_agg(json_build_array(t.id, c.cell, u.username) order by t.id, c.cell)
                filter (where t.id is not null),
              '[]'::json)
             from public.tickets t
             join public.users u on u.id = t.user_id
             cross join lateral unnest(case when cardinality(t.cells) > 0 then t.cells else array[t.cell] end) as c(cell)
            where t.round_id = ${roundId}
              and c.cell is not null
              ${full ? sql`` : sql`and t.version > ${since}`}) as tickets,
          (select coalesce(max(version), 0)::bigint from public.tickets where round_id = ${roundId}) as cursor,
          (select coalesce(
              json_agg(
                json_build_object(
                  'roundId', w.round_id,
                  'cell', w.cell,
                  'username', w.username,
                  'nickname', w.nickname,
                  'avatar', w.avatar,
                  'prize', w.prize,
                  'place', w.place,
                  'at', w.won_at
                ) order by w.won_at desc, w.round_id desc,
                  case w.place when 'full' then 0 when 'lucky1' then 1 when 'lucky2' then 2 when 'lucky3' then 3 else 4 end,
                  w.cell asc
              ),
              '[]'::json)
             from (
               select
                 p.round_id, p.cell, p.username, p.nickname, p.avatar, p.prize, p.place,
                 coalesce(extract(epoch from coalesce(p.drawn_at, p.ends_at)) * 1000, 0)::bigint as won_at
               from payout_rows p
               where p.username is not null
                 and p.prize > 0
               order by coalesce(p.drawn_at, p.ends_at) desc, p.round_id desc,
                 case p.place when 'full' then 0 when 'lucky1' then 1 when 'lucky2' then 2 when 'lucky3' then 3 else 4 end,
                 p.cell asc
               limit 80
             ) w) as winners,
          (select coalesce(sum(tx.amount), 0)::bigint
             from public.transactions tx
            where tx.type = 'prize'
              and tx.created_at >= ${todayStart}) as "todayTotal",
          (select count(distinct rp.user_id)::int
             from public.round_participants rp
            where rp.round_id = ${roundId}) as participants,
          ${meId !== null
            ? sql`exists (select 1 from public.round_participants rp where rp.round_id = ${roundId} and rp.user_id = ${meId})`
            : sql`false`} as joined
      `),
      distributionQuery,
    ]);
    const feed = resultRows<FeedRow>(feedRaw)[0];
    const rules = feed?.rules ?? [];
    const cancelled = feed?.cancelled ?? null;
    const sold: [number, number, string][] = (feed?.tickets ?? []).map(([id, cell, username]) => [
      Number(id),
      Number(cell),
      String(username),
    ]);
    const maxVersion = Number(feed?.cursor ?? 0);
    const ticketCursor = round ? (full ? maxVersion : Math.max(since, maxVersion)) : since;
    const participants = Number(feed?.participants ?? 0);
    const joined = me && me.role === "member" ? !!feed?.joined : false;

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
      winners: (feed?.winners ?? []).map((w) => ({
        roundId: Number(w.roundId),
        cell: Number(w.cell ?? 0),
        username: String(w.username),
        nickname: cleanNickname(w.nickname),
        avatar: normalizeAvatar(w.avatar),
        prize: Number(w.prize ?? 0),
        place: payoutPlace(w.place),
        at: w.at !== null && w.at !== undefined ? Number(w.at) : 0,
      })),
      todayWon: Number(feed?.todayTotal ?? 0),
      lastCancelled:
        cancelled?.cancelledAt !== null && cancelled?.cancelledAt !== undefined
          ? {
              roundId: Number(cancelled.id),
              at: Number(cancelled.cancelledAt),
              minParticipants: Number(cancelled.minParticipants),
            }
          : null,
      me,
    };
    return state;
  });
}
