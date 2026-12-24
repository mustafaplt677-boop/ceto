import { and, desc, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { paymentRequests, users } from "@/db/schema";
import { handle, pageParams, requireAdmin } from "@/lib/api";
import type { PaymentStatus } from "@/lib/constants";
import { likePattern } from "@/lib/queries";
import type { PaymentRequestRow, PaymentsResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

const processors = alias(users, "processors");
const STATUSES: PaymentStatus[] = ["pending", "approved", "rejected"];

/** Admin payment request list with status filter, search and aggregate counts. */
export async function GET(request: Request) {
  return handle(async () => {
    await requireAdmin();
    const params = new URL(request.url).searchParams;
    const { page, pageSize, offset } = pageParams(params, 20);
    const conditions: (SQL | undefined)[] = [];

    const status = params.get("status");
    if (status && STATUSES.includes(status as PaymentStatus)) {
      conditions.push(eq(paymentRequests.status, status as PaymentStatus));
    }

    const q = params.get("q")?.trim();
    if (q) {
      if (/^\d+$/.test(q)) {
        conditions.push(eq(paymentRequests.id, Number(q)));
      } else {
        const pattern = likePattern(q.slice(0, 60));
        conditions.push(
          or(
            ilike(users.username, pattern),
            ilike(users.fullName, pattern),
            ilike(paymentRequests.reference, pattern),
          ),
        );
      }
    }
    const where = conditions.length ? and(...conditions) : undefined;

    const [rows, countRows, grouped] = await Promise.all([
      db
        .select({
          id: paymentRequests.id,
          userId: paymentRequests.userId,
          username: users.username,
          fullName: users.fullName,
          methodId: paymentRequests.methodId,
          methodName: paymentRequests.methodName,
          amount: paymentRequests.amount,
          reference: paymentRequests.reference,
          note: paymentRequests.note,
          status: paymentRequests.status,
          adminNote: paymentRequests.adminNote,
          processedByUsername: processors.username,
          processedAt: paymentRequests.processedAt,
          balanceAfter: paymentRequests.balanceAfter,
          createdAt: paymentRequests.createdAt,
        })
        .from(paymentRequests)
        .innerJoin(users, eq(users.id, paymentRequests.userId))
        .leftJoin(processors, eq(processors.id, paymentRequests.processedBy))
        .where(where)
        .orderBy(desc(paymentRequests.createdAt), desc(paymentRequests.id))
        .limit(pageSize)
        .offset(offset),
      db
        .select({ total: sql<number>`count(*)::int` })
        .from(paymentRequests)
        .innerJoin(users, eq(users.id, paymentRequests.userId))
        .where(where),
      db
        .select({
          status: paymentRequests.status,
          count: sql<number>`count(*)::int`,
          amount: sql<number>`coalesce(sum(${paymentRequests.amount}), 0)::int`,
        })
        .from(paymentRequests)
        .groupBy(paymentRequests.status),
    ]);

    const counts: Record<PaymentStatus, number> = { pending: 0, approved: 0, rejected: 0 };
    let pendingAmount = 0;
    for (const row of grouped) {
      counts[row.status] = row.count;
      if (row.status === "pending") pendingAmount = row.amount;
    }

    const data: PaymentsResponse = {
      rows: rows.map(
        (row): PaymentRequestRow => ({
          ...row,
          processedAt: row.processedAt ? row.processedAt.toISOString() : null,
          createdAt: row.createdAt.toISOString(),
        }),
      ),
      total: countRows[0]?.total ?? 0,
      page,
      pageSize,
      counts,
      pendingAmount,
    };
    return data;
  });
}
