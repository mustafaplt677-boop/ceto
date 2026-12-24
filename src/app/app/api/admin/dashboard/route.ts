import { and, desc, eq, gt, gte, isNotNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { paymentRequests, rounds, systemLogs, transactions, users, withdrawalRequests } from "@/db/schema";
import { handle, requireAdmin } from "@/lib/api";
import { CELL_COUNT, phaseAt } from "@/lib/constants";
import { istanbulDay } from "@/lib/format";
import { countParticipants, getLatestRound, getSettings, syncRounds } from "@/lib/game";
import type { DashboardData } from "@/lib/types";

export const dynamic = "force-dynamic";

const DAY_MS = 86_400_000;

export async function GET() {
  return handle(async () => {
    await requireAdmin();
    await syncRounds();

    const now = Date.now();
    const days = Array.from({ length: 14 }, (_, i) => istanbulDay(new Date(now - (13 - i) * DAY_MS)));
    const firstDay = new Date(`${days[0]}T00:00:00+03:00`);
    const todayStart = new Date(`${days[13]}T00:00:00+03:00`).toISOString();
    const txDay = sql<string>`to_char(${transactions.createdAt} at time zone 'Europe/Istanbul', 'YYYY-MM-DD')`;
    const userDay = sql<string>`to_char(${users.createdAt} at time zone 'Europe/Istanbul', 'YYYY-MM-DD')`;
    const roundDay = sql<string>`to_char(${rounds.startedAt} at time zone 'Europe/Istanbul', 'YYYY-MM-DD')`;
    const sales = sql<number>`coalesce(-sum(${transactions.amount}) filter (where ${transactions.type} = 'purchase'), 0)::int`;
    const prizes = sql<number>`coalesce(sum(${transactions.amount}) filter (where ${transactions.type} = 'prize'), 0)::int`;
    const participantsPerRound = sql<number>`(select count(distinct t.user_id)::int from tickets t where t.round_id = ${rounds.id})`;

    const [
      memberRows,
      moneyRows,
      recent,
      dailyMoney,
      dailyMembers,
      dailyRounds,
      paymentRows,
      withdrawalRows,
      winnerRows,
      logRows,
      config,
      latest,
    ] = await Promise.all([
      db
        .select({
          count: sql<number>`count(*)::int`,
          active: sql<number>`count(*) filter (where ${users.status} = 'active')::int`,
          balance: sql<number>`coalesce(sum(${users.balance}), 0)::int`,
          newToday: sql<number>`count(*) filter (where ${users.createdAt} >= ${todayStart}::timestamptz)::int`,
        })
        .from(users)
        .where(eq(users.role, "member")),
      db.select({ sales, prizes }).from(transactions),
      db
        .select()
        .from(rounds)
        .where(and(eq(rounds.status, "drawn"), gt(rounds.soldCount, 0)))
        .orderBy(desc(rounds.id))
        .limit(30),
      db
        .select({ day: txDay, sales, prizes })
        .from(transactions)
        .where(gte(transactions.createdAt, firstDay))
        .groupBy(sql`1`),
      db
        .select({ day: userDay, count: sql<number>`count(*)::int` })
        .from(users)
        .where(and(eq(users.role, "member"), gte(users.createdAt, firstDay)))
        .groupBy(sql`1`),
      db
        .select({
          day: roundDay,
          total: sql<number>`count(*)::int`,
          winners: sql<number>`count(*) filter (where ${rounds.winnerUserId} is not null)::int`,
          participants: sql<number>`coalesce(sum(${participantsPerRound}), 0)::int`,
        })
        .from(rounds)
        .where(gte(rounds.startedAt, firstDay))
        .groupBy(sql`1`),
      db
        .select({
          total: sql<number>`coalesce(sum(${paymentRequests.amount}) filter (where ${paymentRequests.status} = 'approved'), 0)::int`,
          pendingCount: sql<number>`count(*) filter (where ${paymentRequests.status} = 'pending')::int`,
          pendingAmount: sql<number>`coalesce(sum(${paymentRequests.amount}) filter (where ${paymentRequests.status} = 'pending'), 0)::int`,
        })
        .from(paymentRequests),
      db
        .select({
          pendingCount: sql<number>`count(*) filter (where ${withdrawalRequests.status} = 'pending')::int`,
          pendingAmount: sql<number>`coalesce(sum(${withdrawalRequests.amount}) filter (where ${withdrawalRequests.status} = 'pending'), 0)::int`,
        })
        .from(withdrawalRequests),
      db.select({ total: sql<number>`count(*)::int` }).from(rounds).where(isNotNull(rounds.winnerUserId)),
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
        .orderBy(desc(systemLogs.createdAt), desc(systemLogs.id))
        .limit(10),
      getSettings(),
      getLatestRound(),
    ]);

    const members = memberRows[0];
    const money = moneyRows[0];
    const payments = paymentRows[0];
    const withdrawals = withdrawalRows[0];
    const phase = latest
      ? phaseAt(now, {
          selectionEndsAt: latest.selectionEndsAt.getTime(),
          drawAt: latest.drawAt.getTime(),
          endsAt: latest.endsAt.getTime(),
          status: latest.status,
          purchaseOpen: latest.purchaseOpenedAt !== null,
        })
      : null;
    const liveActive = !!latest && !!phase && phase !== "ended" && phase !== "cancelled";
    const liveParticipants = latest && liveActive ? await countParticipants(latest.id) : 0;

    const data: DashboardData = {
      memberCount: members?.count ?? 0,
      activeMembers: members?.active ?? 0,
      newToday: members?.newToday ?? 0,
      totalBalance: members?.balance ?? 0,
      totalSales: money?.sales ?? 0,
      totalPrizes: money?.prizes ?? 0,
      difference: (money?.sales ?? 0) - (money?.prizes ?? 0),
      totalPayments: payments?.total ?? 0,
      pendingPaymentCount: payments?.pendingCount ?? 0,
      pendingPaymentAmount: payments?.pendingAmount ?? 0,
      pendingWithdrawalCount: withdrawals?.pendingCount ?? 0,
      pendingWithdrawalAmount: withdrawals?.pendingAmount ?? 0,
      totalWinners: winnerRows[0]?.total ?? 0,
      running: config.roundsRunning,
      maintenance: config.maintenanceMode,
      live:
        latest && phase && phase !== "ended" && phase !== "cancelled"
          ? {
              roundId: latest.id,
              soldCount: latest.soldCount,
              capacity: latest.capacity ?? CELL_COUNT,
              sales: latest.soldCount * latest.price,
              phase,
              endsAt: latest.endsAt.getTime(),
              participants: liveParticipants,
              minParticipants: latest.minParticipants,
              status: latest.status,
            }
          : null,
      now,
      rounds: recent.reverse().map((r) => ({
        id: r.id,
        sales: r.soldCount * r.price,
        payout: r.winnerUserId ? r.prize : 0,
      })),
      daily: days.map((day) => {
        const m = dailyMoney.find((d) => d.day === day);
        const g = dailyRounds.find((d) => d.day === day);
        return {
          day,
          sales: m?.sales ?? 0,
          prizes: m?.prizes ?? 0,
          difference: (m?.sales ?? 0) - (m?.prizes ?? 0),
          newMembers: dailyMembers.find((d) => d.day === day)?.count ?? 0,
          rounds: g?.total ?? 0,
          winners: g?.winners ?? 0,
          participants: g?.participants ?? 0,
        };
      }),
      recentLogs: logRows.map((log) => ({
        id: log.id,
        createdAt: log.createdAt.toISOString(),
        userId: log.userId,
        username: log.username,
        actorRole: log.actorRole,
        category: log.category,
        action: log.action,
        description: log.description,
      })),
    };
    return data;
  });
}
