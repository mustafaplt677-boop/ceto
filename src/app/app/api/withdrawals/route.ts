import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { users, withdrawalRequests } from "@/db/schema";
import { handle, positiveInt, readBody, requireUser, text } from "@/lib/api";
import { isWithdrawMode, MAX_ADJUSTMENT, WITHDRAW_MODES, type WithdrawMode } from "@/lib/constants";
import { ApiError } from "@/lib/errors";
import { getSettings } from "@/lib/game";
import { logEvent } from "@/lib/logs";
import { broadcast } from "@/lib/realtime";
import { getWithdrawSummary, isValidIban, maskIban, normalizeIban } from "@/lib/withdrawals";
import type { MemberWithdrawalRow, MemberWithdrawalsResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

const MAX_PENDING = 3;

async function memberMode(): Promise<WithdrawMode> {
  const config = await getSettings();
  return isWithdrawMode(config.withdrawMode) ? config.withdrawMode : "balance";
}

/** The member's own withdrawal requests plus the currently withdrawable limit. */
export async function GET() {
  return handle(async () => {
    const user = await requireUser();
    if (user.role !== "member") throw new ApiError(403, "Çekim talepleri yalnızca üye hesapları içindir.");
    const mode = await memberMode();
    const [rows, summary] = await Promise.all([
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
        .where(eq(withdrawalRequests.userId, user.id))
        .orderBy(desc(withdrawalRequests.id))
        .limit(50),
      getWithdrawSummary(user.id, mode),
    ]);
    const data: MemberWithdrawalsResponse = {
      rows: rows.map((row): MemberWithdrawalRow => ({ ...row, createdAt: row.createdAt.toISOString() })),
      summary,
    };
    return data;
  });
}

/** Body: { amount, iban, accountHolder, bankName?, note? } — creates a pending withdrawal request. */
export async function POST(request: Request) {
  return handle(async () => {
    const body = await readBody(request);
    const user = await requireUser();
    if (user.role !== "member") throw new ApiError(403, "Çekim talepleri yalnızca üye hesapları içindir.");

    const amount = positiveInt(body.amount);
    const accountHolder = text(body.accountHolder, 120);
    const bankName = text(body.bankName, 80);
    const iban = normalizeIban(typeof body.iban === "string" ? body.iban : "");
    const note = text(body.note, 300) || null;

    if (!amount || amount > MAX_ADJUSTMENT) throw new ApiError(400, "Geçerli bir çekim tutarı girin.");
    if (accountHolder.length < 3) throw new ApiError(400, "Hesap sahibi ad soyad en az 3 karakter olmalı.");
    if (!isValidIban(iban)) throw new ApiError(400, "Geçerli bir IBAN girin (ör. TR00 0000 0000 0000 0000 0000 00).");
    if (typeof body.note === "string" && body.note.length > 300) {
      throw new ApiError(400, "Not en fazla 300 karakter olabilir.");
    }

    const result = await db.transaction(async (tx) => {
      const [member] = await tx.select().from(users).where(eq(users.id, user.id)).for("update");
      if (!member || member.role !== "member") throw new ApiError(403, "Çekim talepleri yalnızca üye hesapları içindir.");

      const config = await getSettings(tx);
      const mode: WithdrawMode = isWithdrawMode(config.withdrawMode) ? config.withdrawMode : "balance";
      const [pendingRow] = await tx
        .select({ pending: sql<number>`count(*)::int` })
        .from(withdrawalRequests)
        .where(and(eq(withdrawalRequests.userId, member.id), eq(withdrawalRequests.status, "pending")));
      if ((pendingRow?.pending ?? 0) >= MAX_PENDING) {
        throw new ApiError(409, `En fazla ${MAX_PENDING} bekleyen çekim talebi oluşturabilirsiniz.`);
      }

      const summary = await getWithdrawSummary(member.id, mode, tx);
      if (amount > summary.maxWithdrawable) {
        throw new ApiError(
          400,
          summary.maxWithdrawable > 0
            ? `Çekilebilir tutar en fazla ${summary.maxWithdrawable} kredi. Geçerli kapsam: ${WITHDRAW_MODES[mode]}.`
            : `Şu anda çekilebilir bakiyeniz yok. Geçerli kapsam: ${WITHDRAW_MODES[mode]}.`,
        );
      }

      const [created] = await tx
        .insert(withdrawalRequests)
        .values({ userId: member.id, amount, bankName, accountHolder, iban, note })
        .returning();

      await logEvent(
        {
          userId: member.id,
          username: member.username,
          actorRole: "member",
          category: "withdrawal",
          action: "withdrawal_requested",
          description: `${member.username} #${created.id} numaralı çekim talebini oluşturdu: ${amount} kredi, IBAN ${maskIban(iban)}, hesap sahibi ${accountHolder}.`,
          meta: { requestId: created.id, amount, iban, accountHolder, bankName, mode },
        },
        tx,
      );

      return {
        created,
        summary: await getWithdrawSummary(member.id, mode, tx),
      };
    });

    await broadcast("admin", "refresh", {});

    const row: MemberWithdrawalRow = {
      id: result.created.id,
      amount: result.created.amount,
      bankName: result.created.bankName,
      accountHolder: result.created.accountHolder,
      iban: result.created.iban,
      note: result.created.note,
      status: result.created.status,
      adminNote: result.created.adminNote,
      createdAt: result.created.createdAt.toISOString(),
    };
    return { request: row, summary: result.summary };
  });
}
