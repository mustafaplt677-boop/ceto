import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { paymentRequests, rounds, tickets, transactions, users, withdrawalRequests } from "@/db/schema";
import { handle, rateLimit, readBody, requireUser } from "@/lib/api";
import { cleanNickname, normalizeAvatar } from "@/lib/avatars";
import { projectedPrize } from "@/lib/distribution";
import { ApiError } from "@/lib/errors";
import { countParticipants, getLatestRound, hasJoined, syncRounds } from "@/lib/game";
import { logEvent } from "@/lib/logs";
import { listTransactions } from "@/lib/queries";
import type { MemberPaymentRow, MemberWithdrawalRow, PlayerPanelData } from "@/lib/types";
import { validateNickname } from "@/lib/validation";

export const dynamic = "force-dynamic";

/** The signed-in user's own panel data: profile, totals, ledger, payments, games and active squares. */
export async function GET() {
  return handle(async () => {
    const session = await requireUser();
    await syncRounds();
    const id = session.id;

    const [profiles, [totals], [txCount], [roundCount], [winCount], ledger, paymentRows, withdrawalRows, gameHistory, rewards, round] =
      await Promise.all([
        db
          .select({
            id: users.id,
            username: users.username,
            nickname: users.nickname,
            avatar: users.avatar,
            fullName: users.fullName,
            firstName: users.firstName,
            lastName: users.lastName,
            email: users.email,
            tcKimlikNo: users.tcKimlikNo,
            birthDate: users.birthDate,
            phone: users.phone,
            role: users.role,
            status: users.status,
            balance: users.balance,
            createdAt: users.createdAt,
            lastLoginAt: users.lastLoginAt,
          })
          .from(users)
          .where(eq(users.id, id)),
        db
          .select({
            totalLoaded: sql<number>`coalesce(sum(${transactions.amount}) filter (where ${transactions.type} in ('load', 'payment')), 0)::int`,
            totalSpent: sql<number>`coalesce(sum(-${transactions.amount}) filter (where ${transactions.type} in ('purchase', 'deduct')), 0)::int`,
            totalWon: sql<number>`coalesce(sum(${transactions.amount}) filter (where ${transactions.type} = 'prize'), 0)::int`,
            totalRefunded: sql<number>`coalesce(sum(${transactions.amount}) filter (where ${transactions.type} = 'refund'), 0)::int`,
          })
          .from(transactions)
          .where(eq(transactions.userId, id)),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(transactions)
          .where(eq(transactions.userId, id)),
        db
          .select({ count: sql<number>`count(distinct ${tickets.roundId})::int` })
          .from(tickets)
          .where(eq(tickets.userId, id)),
        db
          .select({ count: sql<number>`count(distinct ${transactions.roundId})::int` })
          .from(transactions)
          .where(and(eq(transactions.userId, id), eq(transactions.type, "prize"))),
        listTransactions(eq(transactions.userId, id), 25),
        db
          .select({
            id: paymentRequests.id,
            methodName: paymentRequests.methodName,
            amount: paymentRequests.amount,
            reference: paymentRequests.reference,
            note: paymentRequests.note,
            status: paymentRequests.status,
            adminNote: paymentRequests.adminNote,
            createdAt: paymentRequests.createdAt,
          })
          .from(paymentRequests)
          .where(eq(paymentRequests.userId, id))
          .orderBy(desc(paymentRequests.id))
          .limit(10),
        db
          .select({
            id: withdrawalRequests.id,
            amount: withdrawalRequests.amount,
            bankName: withdrawalRequests.bankName,
            accountHolder: withdrawalRequests.accountHolder,
            iban: withdrawalRequests.iban,
            note: withdrawalRequests.note,
            status: withdrawalRequests.status,
            adminNote: withdrawalRequests.adminNote,
            createdAt: withdrawalRequests.createdAt,
          })
          .from(withdrawalRequests)
          .where(eq(withdrawalRequests.userId, id))
          .orderBy(desc(withdrawalRequests.id))
          .limit(10),
        db
          .select({
            roundId: rounds.id,
            startedAt: rounds.startedAt,
            cells: sql<number>`coalesce(sum(case when cardinality(${tickets.cells}) > 0 then cardinality(${tickets.cells}) else (case when ${tickets.cell} is not null then 1 else 0 end) end), 0)::int`,
            spent: sql<number>`coalesce(sum(${tickets.price}), 0)::int`,
            won: sql<boolean>`exists (select 1 from transactions tx where tx.user_id = ${id} and tx.round_id = rounds.id and tx.type = 'prize')`,
            prize: sql<number>`coalesce((select sum(tx.amount) from transactions tx where tx.user_id = ${id} and tx.round_id = rounds.id and tx.type = 'prize'), 0)::int`,
          })
          .from(tickets)
          .innerJoin(rounds, eq(rounds.id, tickets.roundId))
          .where(eq(tickets.userId, id))
          .groupBy(rounds.id)
          .orderBy(desc(rounds.id))
          .limit(15),
        db
          .select({
            roundId: transactions.roundId,
            cell: transactions.cell,
            prize: transactions.amount,
            drawnAt: rounds.drawnAt,
          })
          .from(transactions)
          .innerJoin(rounds, eq(rounds.id, transactions.roundId))
          .where(and(eq(transactions.userId, id), eq(transactions.type, "prize")))
          .orderBy(desc(transactions.id))
          .limit(15),
        getLatestRound(),
      ]);

    const profile = profiles[0];
    if (!profile) throw new Error("Hesap bulunamadı.");

    const payments: MemberPaymentRow[] = paymentRows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
    }));
    const withdrawals: MemberWithdrawalRow[] = withdrawalRows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
    }));

    let activeRound: PlayerPanelData["activeRound"] = null;
    if (round) {
      const cellsResult: unknown = await db.execute(sql`
        select distinct c.cell::int as cell
          from public.tickets t
          cross join lateral unnest(case when cardinality(t.cells) > 0 then t.cells else array[t.cell] end) as c(cell)
         where t.round_id = ${round.id} and t.user_id = ${id} and c.cell is not null
         order by cell
      `);
      const cellRows =
        ((cellsResult as { rows?: { cell: number }[] }).rows ?? (Array.isArray(cellsResult) ? cellsResult : [])) as { cell: number }[];
      const [participants, joined] = await Promise.all([
        countParticipants(round.id),
        hasJoined(round.id, id),
      ]);
      activeRound = {
        id: round.id,
        status: round.status,
        minParticipants: round.minParticipants,
        participants,
        purchaseOpen: round.purchaseOpenedAt !== null,
        joined,
        price: round.price,
        prize:
          round.status === "open" && round.winnerPercentage !== null
            ? projectedPrize(round.soldCount * round.price, round.poolBefore ?? 0, round.winnerPercentage)
            : round.prize,
        endsAt: round.endsAt.getTime(),
        myCells: cellRows.map((row) => Number(row.cell)),
      };
    }

    const data: PlayerPanelData = {
      profile: {
        ...profile,
        avatar: normalizeAvatar(profile.avatar),
        createdAt: profile.createdAt.toISOString(),
        lastLoginAt: profile.lastLoginAt ? profile.lastLoginAt.toISOString() : null,
      },
      stats: {
        ...totals,
        roundsPlayed: roundCount?.count ?? 0,
        wins: winCount?.count ?? 0,
      },
      transactions: ledger,
      transactionCount: txCount?.count ?? 0,
      payments,
      withdrawals,
      gameHistory: gameHistory.map((entry) => ({
        roundId: entry.roundId,
        startedAt: entry.startedAt.toISOString(),
        cells: entry.cells,
        spent: entry.spent,
        won: entry.won,
        prize: entry.prize,
      })),
      rewards: rewards.map((reward) => ({
        roundId: reward.roundId ?? 0,
        cell: reward.cell ?? 0,
        prize: reward.prize,
        drawnAt: reward.drawnAt ? reward.drawnAt.toISOString() : "",
      })),
      activeRound,
    };
    return data;
  });
}

/** Saves the caller's display nickname (rumuz) and bay/bayan avatar. */
export async function POST(request: Request) {
  return handle(async () => {
    const payload = await readBody(request);
    const user = await requireUser();
    rateLimit(`profile:${user.id}`, 20, 60_000);

    const nickname = cleanNickname(typeof payload.nickname === "string" ? payload.nickname.slice(0, 60) : "");
    const problem = validateNickname(nickname ?? "");
    if (problem) throw new ApiError(400, problem);
    if (payload.avatar !== "bay" && payload.avatar !== "bayan") {
      throw new ApiError(400, "Geçersiz avatar seçimi.");
    }
    const avatar = normalizeAvatar(payload.avatar);

    await db.update(users).set({ nickname, avatar }).where(eq(users.id, user.id));
    await logEvent({
      userId: user.id,
      username: user.username,
      actorRole: user.role === "admin" ? "admin" : "member",
      category: "member",
      action: "profile_updated",
      description: `${user.username} profilini güncelledi (rumuz: ${nickname ?? "—"}, avatar: ${avatar}).`,
      meta: { nickname, avatar },
    });
    return { ok: true, nickname, avatar };
  });
}
