import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { paymentMethods, paymentRequests } from "@/db/schema";
import { handle, positiveInt, readBody, requireUser, text } from "@/lib/api";
import { MAX_ADJUSTMENT } from "@/lib/constants";
import { ApiError } from "@/lib/errors";
import { logEvent } from "@/lib/logs";
import { broadcast } from "@/lib/realtime";
import type { MemberPaymentRow } from "@/lib/types";

export const dynamic = "force-dynamic";

const MAX_PENDING = 5;

/** The member's own payment requests, newest first. */
export async function GET() {
  return handle(async () => {
    const user = await requireUser();
    if (user.role !== "member") throw new ApiError(403, "Ödeme talepleri yalnızca üye hesapları içindir.");
    const rows = await db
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
      .where(eq(paymentRequests.userId, user.id))
      .orderBy(desc(paymentRequests.id))
      .limit(50);
    const data: MemberPaymentRow[] = rows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
    }));
    return { rows: data };
  });
}

/** Body: { methodId, amount, reference, note? } — creates a pending payment request. */
export async function POST(request: Request) {
  return handle(async () => {
    const body = await readBody(request);
    const user = await requireUser();
    if (user.role !== "member") throw new ApiError(403, "Ödeme talepleri yalnızca üye hesapları içindir.");

    const methodId = positiveInt(body.methodId);
    const amount = positiveInt(body.amount);
    const reference = text(body.reference, 200);
    const note = text(body.note, 300) || null;
    if (!methodId) throw new ApiError(400, "Ödeme yöntemi seçin.");
    if (!amount || amount > MAX_ADJUSTMENT) throw new ApiError(400, "Geçerli bir tutar girin.");
    if (reference.length < 3) throw new ApiError(400, "İşlem referansı en az 3 karakter olmalı.");
    if (body.reference !== undefined && String(body.reference).length > 200) {
      throw new ApiError(400, "İşlem referansı en fazla 200 karakter olabilir.");
    }

    const [method] = await db
      .select()
      .from(paymentMethods)
      .where(and(eq(paymentMethods.id, methodId), eq(paymentMethods.isActive, true)));
    if (!method) throw new ApiError(400, "Seçilen ödeme yöntemi aktif değil.");

    const [pendingRow] = await db
      .select({ pending: sql<number>`count(*)::int` })
      .from(paymentRequests)
      .where(and(eq(paymentRequests.userId, user.id), eq(paymentRequests.status, "pending")));
    if ((pendingRow?.pending ?? 0) >= MAX_PENDING) {
      throw new ApiError(409, `En fazla ${MAX_PENDING} bekleyen ödeme talebi oluşturabilirsiniz.`);
    }

    const methodName = method.network ? `${method.name} (${method.network})` : method.name;
    const [created] = await db
      .insert(paymentRequests)
      .values({ userId: user.id, methodId: method.id, methodName, amount, reference, note })
      .returning();

    await logEvent({
      userId: user.id,
      username: user.username,
      actorRole: "member",
      category: "payment",
      action: "payment_requested",
      description: `${user.username} #${created.id} numaralı ödeme talebini oluşturdu: ${amount} kredi, ${methodName}, referans ${reference}.`,
      meta: { requestId: created.id, amount, methodId: method.id },
    });
    await broadcast("admin", "refresh", {});

    const row: MemberPaymentRow = {
      id: created.id,
      methodName: created.methodName,
      amount: created.amount,
      reference: created.reference,
      note: created.note,
      status: created.status,
      adminNote: created.adminNote,
      createdAt: created.createdAt.toISOString(),
    };
    return { request: row };
  });
}
