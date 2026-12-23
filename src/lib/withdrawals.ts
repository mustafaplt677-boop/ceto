import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { transactions, users, withdrawalRequests } from "@/db/schema";
import type { WithdrawMode } from "./constants";
import type { WithdrawSummary } from "./types";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Executor = typeof db | Tx;

const IBAN_RE = /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/;

export function normalizeIban(value: string) {
  return value.replace(/\s+/g, "").toUpperCase();
}

export function isValidIban(value: string) {
  return IBAN_RE.test(value);
}

export function maskIban(value: string) {
  return value.length > 8 ? `${value.slice(0, 4)}…${value.slice(-4)}` : value;
}

/**
 * Withdrawable limit for a member under the current mode. Approved withdrawals are deducted
 * from the allowance, pending requests are reserved from the usable balance.
 */
export async function getWithdrawSummary(
  userId: number,
  mode: WithdrawMode,
  executor: Executor = db,
): Promise<WithdrawSummary> {
  const [[account], [totals], [pending]] = await Promise.all([
    executor.select({ balance: users.balance }).from(users).where(eq(users.id, userId)),
    executor
      .select({
        totalLoaded: sql<number>`coalesce(sum(${transactions.amount}) filter (where ${transactions.type} in ('load', 'payment')), 0)::int`,
        totalWon: sql<number>`coalesce(sum(${transactions.amount}) filter (where ${transactions.type} = 'prize'), 0)::int`,
        totalWithdrawn: sql<number>`coalesce(sum(-${transactions.amount}) filter (where ${transactions.type} = 'withdraw'), 0)::int`,
      })
      .from(transactions)
      .where(eq(transactions.userId, userId)),
    executor
      .select({ amount: sql<number>`coalesce(sum(${withdrawalRequests.amount}), 0)::int` })
      .from(withdrawalRequests)
      .where(and(eq(withdrawalRequests.userId, userId), eq(withdrawalRequests.status, "pending"))),
  ]);

  const balance = account?.balance ?? 0;
  const totalLoaded = totals?.totalLoaded ?? 0;
  const totalWon = totals?.totalWon ?? 0;
  const totalWithdrawn = totals?.totalWithdrawn ?? 0;
  const pendingAmount = pending?.amount ?? 0;
  const allowance =
    mode === "winnings" ? totalWon - totalWithdrawn : mode === "investment" ? totalLoaded - totalWithdrawn : balance;
  const maxWithdrawable = Math.max(0, Math.min(balance, allowance) - pendingAmount);

  return { mode, balance, pendingAmount, maxWithdrawable, totalWon, totalLoaded, totalWithdrawn };
}
