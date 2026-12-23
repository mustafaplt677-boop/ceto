import { asc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { paymentMethods, paymentRequests } from "@/db/schema";
import { handle, positiveInt, readBody, requireAdmin, text } from "@/lib/api";
import { ensureBootstrap } from "@/lib/bootstrap";
import { ApiError } from "@/lib/errors";
import { logEvent } from "@/lib/logs";
import { broadcast } from "@/lib/realtime";
import type { PaymentMethodRow } from "@/lib/types";

export const dynamic = "force-dynamic";

const columns = {
  id: paymentMethods.id,
  name: paymentMethods.name,
  network: paymentMethods.network,
  address: paymentMethods.address,
  description: paymentMethods.description,
  isActive: paymentMethods.isActive,
  sortOrder: paymentMethods.sortOrder,
};

async function listMethods() {
  const methods: PaymentMethodRow[] = await db
    .select(columns)
    .from(paymentMethods)
    .orderBy(asc(paymentMethods.sortOrder), asc(paymentMethods.id));
  return { methods };
}

function readFields(body: Record<string, unknown>) {
  const name = text(body.name, 60);
  const network = text(body.network, 60);
  const address = text(body.address, 200);
  const description = text(body.description, 500);
  if (name.length < 2) throw new ApiError(400, "Yöntem adı en az 2 karakter olmalı.");
  return { name, network, address, description };
}

/** Body: { action: "create" | "update" | "toggle" | "delete" | "move", ... } */
export async function POST(request: Request) {
  return handle(async () => {
    const body = await readBody(request);
    const admin = await requireAdmin();
    await ensureBootstrap();

    if (body.action === "create") {
      const fields = readFields(body);
      const [maxRow] = await db
        .select({ max: sql<number>`coalesce(max(${paymentMethods.sortOrder}), -1)::int` })
        .from(paymentMethods);
      const [created] = await db
        .insert(paymentMethods)
        .values({ ...fields, isActive: body.isActive === true, sortOrder: (maxRow?.max ?? -1) + 1 })
        .returning({ id: paymentMethods.id });
      await logEvent({
        userId: admin.id,
        username: admin.username,
        actorRole: "admin",
        category: "payment_method",
        action: "payment_method_created",
        description: `${admin.username} yeni ödeme yöntemi ekledi: ${fields.name}${fields.network ? ` (${fields.network})` : ""}.`,
        meta: { methodId: created.id },
      });
    } else if (body.action === "update") {
      const id = positiveInt(body.id);
      if (!id) throw new ApiError(400, "Geçersiz ödeme yöntemi.");
      const [existing] = await db.select().from(paymentMethods).where(eq(paymentMethods.id, id));
      if (!existing) throw new ApiError(404, "Ödeme yöntemi bulunamadı.");
      const fields = readFields(body);
      await db.update(paymentMethods).set({ ...fields, updatedAt: new Date() }).where(eq(paymentMethods.id, id));
      await logEvent({
        userId: admin.id,
        username: admin.username,
        actorRole: "admin",
        category: "payment_method",
        action: "payment_method_updated",
        description: `${admin.username} ödeme yöntemini güncelledi: ${existing.name} → ${fields.name}${fields.network ? ` (${fields.network})` : ""}.`,
        meta: { methodId: id },
      });
    } else if (body.action === "toggle") {
      const id = positiveInt(body.id);
      if (!id) throw new ApiError(400, "Geçersiz ödeme yöntemi.");
      const [existing] = await db.select().from(paymentMethods).where(eq(paymentMethods.id, id));
      if (!existing) throw new ApiError(404, "Ödeme yöntemi bulunamadı.");
      const isActive = typeof body.isActive === "boolean" ? body.isActive : !existing.isActive;
      await db.update(paymentMethods).set({ isActive, updatedAt: new Date() }).where(eq(paymentMethods.id, id));
      await logEvent({
        userId: admin.id,
        username: admin.username,
        actorRole: "admin",
        category: "payment_method",
        action: "payment_method_toggled",
        description: `${admin.username}, ${existing.name} yöntemini ${isActive ? "aktif" : "pasif"} yaptı.`,
        meta: { methodId: id, isActive },
      });
    } else if (body.action === "delete") {
      const id = positiveInt(body.id);
      if (!id) throw new ApiError(400, "Geçersiz ödeme yöntemi.");
      const [existing] = await db.select().from(paymentMethods).where(eq(paymentMethods.id, id));
      if (!existing) throw new ApiError(404, "Ödeme yöntemi bulunamadı.");
      const [pending] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(paymentRequests)
        .where(sql`${paymentRequests.methodId} = ${id} and ${paymentRequests.status} = 'pending'`);
      if ((pending?.count ?? 0) > 0) {
        throw new ApiError(409, "Bekleyen ödeme talebi bulunan yöntem silinemez; pasif yapın.");
      }
      await db.delete(paymentMethods).where(eq(paymentMethods.id, id));
      await logEvent({
        userId: admin.id,
        username: admin.username,
        actorRole: "admin",
        category: "payment_method",
        action: "payment_method_deleted",
        description: `${admin.username} ödeme yöntemini sildi: ${existing.name}.`,
        meta: { methodId: id },
      });
    } else if (body.action === "move") {
      const id = positiveInt(body.id);
      const direction = body.direction === "up" ? -1 : body.direction === "down" ? 1 : 0;
      if (!id || !direction) throw new ApiError(400, "Geçersiz sıralama işlemi.");
      await db.transaction(async (tx) => {
        const all = await tx
          .select({ id: paymentMethods.id })
          .from(paymentMethods)
          .orderBy(asc(paymentMethods.sortOrder), asc(paymentMethods.id));
        const index = all.findIndex((m) => m.id === id);
        if (index < 0) throw new ApiError(404, "Ödeme yöntemi bulunamadı.");
        const target = index + direction;
        if (target < 0 || target >= all.length) return;
        const reordered = [...all];
        [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
        for (let i = 0; i < reordered.length; i += 1) {
          await tx.update(paymentMethods).set({ sortOrder: i }).where(eq(paymentMethods.id, reordered[i].id));
        }
      });
      await logEvent({
        userId: admin.id,
        username: admin.username,
        actorRole: "admin",
        category: "payment_method",
        action: "payment_methods_reordered",
        description: `${admin.username} ödeme yöntemlerinin sırasını değiştirdi.`,
      });
    } else {
      throw new ApiError(400, "Geçersiz işlem.");
    }

    await broadcast("admin", "refresh", {});
    return listMethods();
  });
}

export async function GET() {
  return handle(async () => {
    await requireAdmin();
    await ensureBootstrap();
    return listMethods();
  });
}
