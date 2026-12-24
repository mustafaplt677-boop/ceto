import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { paymentRequests, transactions, users } from "@/db/schema";
import { handle, positiveInt, readBody, requireAdmin, text } from "@/lib/api";
import { ApiError } from "@/lib/errors";
import { logEvent } from "@/lib/logs";
import { broadcast } from "@/lib/realtime";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

const MAX_BALANCE = 1_000_000_000;

/**
 * Body: { action: "approve" | "reject", note? }
 * Approving credits the member's balance once and records a ledger entry.
 * Row locks + conditional status transition make double processing impossible.
 */
export async function POST(request: Request, context: Context) {
  return handle(async () => {
    const body = await readBody(request);
    const admin = await requireAdmin();
    const id = positiveInt((await context.params).id);
    if (!id) throw new ApiError(404, "Ödeme talebi bulunamadı.");
    if (body.action !== "approve" && body.action !== "reject") {
      throw new ApiError(400, "Geçersiz işlem.");
    }
    const action = body.action;
    const note = text(body.note, 300) || null;

    const result = await db.transaction(async (tx) => {
      const [payment] = await tx.select().from(paymentRequests).where(eq(paymentRequests.id, id)).for("update");
      if (!payment) throw new ApiError(404, "Ödeme talebi bulunamadı.");
      if (payment.status !== "pending") throw new ApiError(409, "Bu ödeme talebi zaten işlenmiş.");

      const [member] = await tx.select().from(users).where(eq(users.id, payment.userId)).for("update");
      if (!member) throw new ApiError(404, "Talep sahibi üye bulunamadı.");
      const now = new Date();

      if (action === "approve") {
        const balance = member.balance + payment.amount;
        if (balance > MAX_BALANCE) throw new ApiError(409, "Üye bakiye üst sınırını aşıyor.");
        await tx.update(users).set({ balance }).where(eq(users.id, member.id));
        await tx.insert(transactions).values({
          userId: member.id,
          type: "payment",
          amount: payment.amount,
          balanceAfter: balance,
          note: `Ödeme talebi #${payment.id} onaylandı (${payment.methodName}, ref: ${payment.reference})${note ? ` — ${note}` : ""}`,
          actorId: admin.id,
        });
        const updated = await tx
          .update(paymentRequests)
          .set({
            status: "approved",
            adminNote: note,
            processedBy: admin.id,
            processedAt: now,
            balanceAfter: balance,
          })
          .where(and(eq(paymentRequests.id, id), eq(paymentRequests.status, "pending")))
          .returning({ id: paymentRequests.id });
        if (!updated.length) throw new ApiError(409, "Bu ödeme talebi zaten işlenmiş.");
        await logEvent(
          {
            userId: admin.id,
            username: admin.username,
            actorRole: "admin",
            category: "payment",
            action: "payment_approved",
            description: `${admin.username}, ${member.username} kullanıcısının #${payment.id} numaralı ödeme talebini onayladı: +${payment.amount} kredi.`,
            meta: { requestId: payment.id, memberId: member.id, amount: payment.amount, balanceAfter: balance },
          },
          tx,
        );
        return { status: "approved" as const, balance };
      }

      const updated = await tx
        .update(paymentRequests)
        .set({ status: "rejected", adminNote: note, processedBy: admin.id, processedAt: now })
        .where(and(eq(paymentRequests.id, id), eq(paymentRequests.status, "pending")))
        .returning({ id: paymentRequests.id });
      if (!updated.length) throw new ApiError(409, "Bu ödeme talebi zaten işlenmiş.");
      await logEvent(
        {
          userId: admin.id,
          username: admin.username,
          actorRole: "admin",
          category: "payment",
          action: "payment_rejected",
          description: `${admin.username}, ${member.username} kullanıcısının #${payment.id} numaralı ödeme talebini reddetti: ${payment.amount} kredi.${note ? ` Not: ${note}` : ""}`,
          meta: { requestId: payment.id, memberId: member.id, amount: payment.amount },
        },
        tx,
      );
      return { status: "rejected" as const, balance: member.balance };
    });

    await broadcast("admin", "refresh", {});
    return { ok: true, ...result };
  });
}
