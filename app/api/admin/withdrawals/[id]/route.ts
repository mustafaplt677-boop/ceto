import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { transactions, users, withdrawalRequests } from "@/db/schema";
import { handle, positiveInt, readBody, requireAdmin, text } from "@/lib/api";
import { ApiError } from "@/lib/errors";
import { logEvent } from "@/lib/logs";
import { broadcast } from "@/lib/realtime";
import { maskIban } from "@/lib/withdrawals";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/**
 * Body: { action: "approve" | "reject", note? }
 * Approving deducts the amount from the member's balance once and records a "withdraw" ledger entry.
 * The bank transfer itself is done manually by the administrator. Row locks + conditional status
 * transition make double processing impossible.
 */
export async function POST(request: Request, context: Context) {
  return handle(async () => {
    const body = await readBody(request);
    const admin = await requireAdmin();
    const id = positiveInt((await context.params).id);
    if (!id) throw new ApiError(404, "Çekim talebi bulunamadı.");
    if (body.action !== "approve" && body.action !== "reject") {
      throw new ApiError(400, "Geçersiz işlem.");
    }
    const action = body.action;
    const note = text(body.note, 300) || null;

    const result = await db.transaction(async (tx) => {
      const [withdrawal] = await tx.select().from(withdrawalRequests).where(eq(withdrawalRequests.id, id)).for("update");
      if (!withdrawal) throw new ApiError(404, "Çekim talebi bulunamadı.");
      if (withdrawal.status !== "pending") throw new ApiError(409, "Bu çekim talebi zaten işlenmiş.");

      const [member] = await tx.select().from(users).where(eq(users.id, withdrawal.userId)).for("update");
      if (!member) throw new ApiError(404, "Talep sahibi üye bulunamadı.");
      const now = new Date();

      if (action === "approve") {
        if (member.balance < withdrawal.amount) {
          throw new ApiError(
            409,
            `Üyenin güncel bakiyesi (${member.balance} kredi) bu çekim talebini karşılamıyor. Talebi reddedebilirsiniz.`,
          );
        }
        const balance = member.balance - withdrawal.amount;
        await tx.update(users).set({ balance }).where(eq(users.id, member.id));
        await tx.insert(transactions).values({
          userId: member.id,
          type: "withdraw",
          amount: -withdrawal.amount,
          balanceAfter: balance,
          note: `Çekim talebi #${withdrawal.id} onaylandı (IBAN: ${withdrawal.iban}, hesap sahibi: ${withdrawal.accountHolder})${note ? ` — ${note}` : ""}`,
          actorId: admin.id,
        });
        const updated = await tx
          .update(withdrawalRequests)
          .set({
            status: "approved",
            adminNote: note,
            processedBy: admin.id,
            processedAt: now,
            balanceAfter: balance,
          })
          .where(and(eq(withdrawalRequests.id, id), eq(withdrawalRequests.status, "pending")))
          .returning({ id: withdrawalRequests.id });
        if (!updated.length) throw new ApiError(409, "Bu çekim talebi zaten işlenmiş.");
        await logEvent(
          {
            userId: admin.id,
            username: admin.username,
            actorRole: "admin",
            category: "withdrawal",
            action: "withdrawal_approved",
            description: `${admin.username}, ${member.username} kullanıcısının #${withdrawal.id} numaralı çekim talebini onayladı: -${withdrawal.amount} kredi (IBAN ${maskIban(withdrawal.iban)}). Yeni bakiye: ${balance}.`,
            meta: {
              requestId: withdrawal.id,
              memberId: member.id,
              amount: withdrawal.amount,
              balanceAfter: balance,
              iban: withdrawal.iban,
            },
          },
          tx,
        );
        return { status: "approved" as const, balance };
      }

      const updated = await tx
        .update(withdrawalRequests)
        .set({ status: "rejected", adminNote: note, processedBy: admin.id, processedAt: now })
        .where(and(eq(withdrawalRequests.id, id), eq(withdrawalRequests.status, "pending")))
        .returning({ id: withdrawalRequests.id });
      if (!updated.length) throw new ApiError(409, "Bu çekim talebi zaten işlenmiş.");
      await logEvent(
        {
          userId: admin.id,
          username: admin.username,
          actorRole: "admin",
          category: "withdrawal",
          action: "withdrawal_rejected",
          description: `${admin.username}, ${member.username} kullanıcısının #${withdrawal.id} numaralı çekim talebini reddetti: ${withdrawal.amount} kredi.${note ? ` Not: ${note}` : ""}`,
          meta: { requestId: withdrawal.id, memberId: member.id, amount: withdrawal.amount },
        },
        tx,
      );
      return { status: "rejected" as const, balance: member.balance };
    });

    await broadcast("admin", "refresh", {});
    return { ok: true, ...result };
  });
}
