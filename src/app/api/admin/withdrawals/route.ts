import { and, desc, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { users, withdrawalRequests } from "@/db/schema";
import { handle, pageParams, requireAdmin } from "@/lib/api";
import { isWithdrawMode, type PaymentStatus, type WithdrawMode } from "@/lib/constants";
import { getSettings } from "@/lib/game";
import { likePattern } from "@/lib/queries";
import type { WithdrawalRequestRow, WithdrawalsResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

const processors = alias(users, "processors");
const STATUSES: PaymentStatus[] = ["pending", "approved", "rejected"];

/** Admin withdrawal request list with status filter, search and aggregate counts; ?summary=1 for the nav badge. */
export async function GET(request: Request) {
  return handle(async () => {
    await requireAdmin();
    const params = new URL(request.url).searchParams;

    if (params.get("summary") === "1") {
      const [row] = await db
        .select({ pending: sql<number>`count(*)::int` })
        .from(withdrawalRequests)
        .where(eq(withdrawalRequests.status, "pending"));
      return { pending: row?.pending ?? 0 };
    }

    const { page, pageSize, offset } = pageParams(params, 20);
    const conditions: (SQL | undefined)[] = [];

    const status = params.get("status");
    if (status && STATUSES.includes(status as PaymentStatus)) {
      conditions.push(eq(withdrawalRequests.status, status as PaymentStatus));
    }

    const q = params.get("q")?.trim();
    if (q) {
      if (/^\d+$/.test(q)) {
        conditions.push(eq(withdrawalRequests.id, Number(q)));
      } else {
        const pattern = likePattern(q.slice(0, 60));
        conditions.push(
          or(
            ilike(users.username, pattern),
            ilike(users.fullName, pattern),
            ilike(withdrawalRequests.iban, pattern),
            ilike(withdrawalRequests.accountHolder, pattern),
          ),
        );
      }
    }
    const where = conditions.length ? and(...conditions) : undefined;

    const [rows, countRows, grouped, config] = await Promise.all([
      db
        .select({
          id: withdrawalRequests.id,
          userId: withdrawalRequests.userId,
          username: users.username,
          fullName: users.fullName,
          amount: withdrawalRequests.amount,
          bankName: withdrawalRequests.bankName,
          accountHolder: withdrawalRequests.accountHolder,
          iban: withdrawalRequests.iban,
          note: withdrawalRequests.note,
          status: withdrawalRequests.status,
          adminNote: withdrawalRequests.adminNote,
          processedByUsername: processors.username,
          processedAt: withdrawalRequests.processedAt,
          balanceAfter: withdrawalRequests.balanceAfter,
          createdAt: withdrawalRequests.createdAt,
        })
        .from(withdrawalRequests)
        .innerJoin(users, eq(users.id, withdrawalRequests.userId))
        .leftJoin(processors, eq(processors.id, withdrawalRequests.processedBy))
        .where(where)
        .orderBy(desc(withdrawalRequests.createdAt), desc(withdrawalRequests.id))
        .limit(pageSize)
        .offset(offset),
      db
        .select({ total: sql<number>`count(*)::int` })
        .from(withdrawalRequests)
        .innerJoin(users, eq(users.id, withdrawalRequests.userId))
        .where(where),
      db
        .select({
          status: withdrawalRequests.status,
          count: sql<number>`count(*)::int`,
          amount: sql<number>`coalesce(sum(${withdrawalRequests.amount}), 0)::int`,
        })
        .from(withdrawalRequests)
        .groupBy(withdrawalRequests.status),
      getSettings(),
    ]);

    const counts: Record<PaymentStatus, number> = { pending: 0, approved: 0, rejected: 0 };
    let pendingAmount = 0;
    for (const row of grouped) {
      counts[row.status] = row.count;
      if (row.status === "pending") pendingAmount = row.amount;
    }
    const mode: WithdrawMode = isWithdrawMode(config.withdrawMode) ? config.withdrawMode : "balance";

    const data: WithdrawalsResponse = {
      rows: rows.map(
        (row): WithdrawalRequestRow => ({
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
      mode,
    };
    return data;
  });
}
