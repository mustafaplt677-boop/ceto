import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { rounds, sessions, tickets, transactions, users } from "@/db/schema";
import { handle, positiveInt, readBody, requireAdmin, text } from "@/lib/api";
import { MAX_ADJUSTMENT } from "@/lib/constants";
import { ApiError } from "@/lib/errors";
import { logEvent } from "@/lib/logs";
import { hashPassword } from "@/lib/password";
import { listTransactions, memberColumns } from "@/lib/queries";
import { broadcast } from "@/lib/realtime";
import type { MemberDetail } from "@/lib/types";
import { validatePassword } from "@/lib/validation";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

async function memberId(context: Context) {
  const id = positiveInt((await context.params).id);
  if (!id) throw new ApiError(404, "Üye bulunamadı.");
  return id;
}

const isMember = (id: number) => and(eq(users.id, id), eq(users.role, "member"));

export async function GET(request: Request, context: Context) {
  return handle(async () => {
    await requireAdmin();
    const id = await memberId(context);
    const limit = Math.min(positiveInt(new URL(request.url).searchParams.get("limit")) ?? 20, 500);

    const [member] = await db
      .select({
        ...memberColumns,
        spent: sql<number>`(select coalesce(sum(tickets.price), 0)::int from tickets where tickets.user_id = users.id)`,
        loaded: sql<number>`(select coalesce(sum(transactions.amount), 0)::int from transactions where transactions.user_id = users.id and transactions.type = 'load')`,
      })
      .from(users)
      .where(isMember(id));
    if (!member) throw new ApiError(404, "Üye bulunamadı.");

    const [history, [{ count }], gameHistory, rewards] = await Promise.all([
      listTransactions(eq(transactions.userId, id), limit),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(transactions)
        .where(eq(transactions.userId, id)),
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
        .limit(50),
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
        .limit(50),
    ]);

    const detail: MemberDetail = {
      member: {
        ...member,
        createdAt: member.createdAt.toISOString(),
        lastLoginAt: member.lastLoginAt ? member.lastLoginAt.toISOString() : null,
      },
      transactions: history,
      transactionCount: count,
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
        drawnAt: reward.drawnAt?.toISOString() ?? "",
      })),
    };
    return detail;
  });
}

/** Body: { action: "balance" | "password" | "status", ... } */
export async function POST(request: Request, context: Context) {
  return handle(async () => {
    const body = await readBody(request);
    const admin = await requireAdmin();
    const id = await memberId(context);

    if (body.action === "balance") {
      const amount = positiveInt(body.amount);
      const direction = body.direction;
      if (!amount || amount > MAX_ADJUSTMENT) throw new ApiError(400, "Geçerli bir tutar girin.");
      if (direction !== "load" && direction !== "deduct") throw new ApiError(400, "Geçersiz işlem.");
      const note = text(body.note, 200) || null;

      const result = await db.transaction(async (tx) => {
        const [member] = await tx.select().from(users).where(isMember(id)).for("update");
        if (!member) throw new ApiError(404, "Üye bulunamadı.");
        const delta = direction === "load" ? amount : -amount;
        const balance = member.balance + delta;
        if (balance < 0) throw new ApiError(409, "Düşülecek tutar üyenin bakiyesinden büyük olamaz.");
        if (balance > 1_000_000_000) throw new ApiError(409, "Bakiye üst sınırı aşılıyor.");
        await tx.update(users).set({ balance }).where(eq(users.id, id));
        await tx.insert(transactions).values({
          userId: id,
          type: direction,
          amount: delta,
          balanceAfter: balance,
          note,
          actorId: admin.id,
        });
        await logEvent(
          {
            userId: admin.id,
            username: admin.username,
            actorRole: "admin",
            category: "balance",
            action: direction === "load" ? "balance_loaded" : "balance_deducted",
            description: `${admin.username}, ${member.username} hesabına ${amount} kredi ${
              direction === "load" ? "yükledi" : "düşürdü"
            }. Yeni bakiye: ${balance}.${note ? ` Not: ${note}` : ""}`,
            meta: { memberId: id, memberUsername: member.username, amount: delta, balanceAfter: balance },
          },
          tx,
        );
        return { balance, username: member.username };
      });
      await broadcast("admin", "refresh", {});
      return { balance: result.balance };
    }

    if (body.action === "password") {
      const password = typeof body.password === "string" ? body.password : "";
      const problem = validatePassword(password);
      if (problem) throw new ApiError(400, problem);
      const passwordHash = await hashPassword(password);

      await db.transaction(async (tx) => {
        const [member] = await tx
          .update(users)
          .set({ passwordHash })
          .where(isMember(id))
          .returning({ balance: users.balance, username: users.username });
        if (!member) throw new ApiError(404, "Üye bulunamadı.");
        await tx.delete(sessions).where(eq(sessions.userId, id));
        await tx.insert(transactions).values({
          userId: id,
          type: "password_reset",
          amount: 0,
          balanceAfter: member.balance,
          actorId: admin.id,
        });
        await logEvent(
          {
            userId: admin.id,
            username: admin.username,
            actorRole: "admin",
            category: "member",
            action: "member_password_reset",
            description: `${admin.username}, ${member.username} üyesinin şifresini sıfırladı.`,
            meta: { memberId: id, memberUsername: member.username },
          },
          tx,
        );
      });
      return { ok: true };
    }

    if (body.action === "status") {
      const status = body.status;
      if (status !== "active" && status !== "suspended") throw new ApiError(400, "Geçersiz durum.");

      await db.transaction(async (tx) => {
        const [member] = await tx.select().from(users).where(isMember(id)).for("update");
        if (!member) throw new ApiError(404, "Üye bulunamadı.");
        if (member.status === status) return;
        await tx.update(users).set({ status }).where(eq(users.id, id));
        if (status === "suspended") await tx.delete(sessions).where(eq(sessions.userId, id));
        await tx.insert(transactions).values({
          userId: id,
          type: "status_change",
          amount: 0,
          balanceAfter: member.balance,
          note: status === "suspended" ? "Hesap donduruldu" : "Hesap aktifleştirildi",
          actorId: admin.id,
        });
        await logEvent(
          {
            userId: admin.id,
            username: admin.username,
            actorRole: "admin",
            category: "member",
            action: status === "suspended" ? "member_suspended" : "member_activated",
            description: `${admin.username}, ${member.username} hesabını ${status === "suspended" ? "askıya aldı" : "aktifleştirdi"}.`,
            meta: { memberId: id, memberUsername: member.username, status },
          },
          tx,
        );
      });
      await broadcast("admin", "refresh", {});
      return { ok: true };
    }

    throw new ApiError(400, "Geçersiz işlem.");
  });
}
