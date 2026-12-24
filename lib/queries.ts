import { and, desc, eq, gte, ilike, inArray, lte, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { rounds, transactions, users } from "@/db/schema";
import { CELL_COUNT, phaseAt, TX_TYPES, type TxType } from "./constants";
import type { Round } from "./game";
import type { RoundRow, TxRow } from "./types";

export function likePattern(value: string) {
  return `%${value.replace(/[\\%_]/g, "\\$&")}%`;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function turkeyDate(value: string | null, time: string) {
  if (!value || !DATE_RE.test(value)) return null;
  const date = new Date(`${value}T${time}+03:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Builds the WHERE clause for the history screen, the CSV export and balance operations. */
export function transactionFilter(params: URLSearchParams): SQL | undefined {
  const conditions: (SQL | undefined)[] = [];
  const from = turkeyDate(params.get("from"), "00:00:00.000");
  const to = turkeyDate(params.get("to"), "23:59:59.999");
  if (from) conditions.push(gte(transactions.createdAt, from));
  if (to) conditions.push(lte(transactions.createdAt, to));

  const member = params.get("member")?.trim();
  if (member) {
    const pattern = likePattern(member.slice(0, 60));
    conditions.push(or(ilike(users.username, pattern), ilike(users.fullName, pattern)));
  }

  const type = params.get("type");
  if (type === "adjust") conditions.push(inArray(transactions.type, ["load", "deduct"]));
  else if (type && type in TX_TYPES) conditions.push(eq(transactions.type, type as TxType));

  return conditions.length ? and(...conditions) : undefined;
}

const actors = alias(users, "actors");

export async function listTransactions(where: SQL | undefined, limit: number, offset = 0) {
  const rows = await db
    .select({
      id: transactions.id,
      createdAt: transactions.createdAt,
      userId: transactions.userId,
      username: users.username,
      fullName: users.fullName,
      type: transactions.type,
      amount: transactions.amount,
      balanceAfter: transactions.balanceAfter,
      roundId: transactions.roundId,
      cell: transactions.cell,
      note: transactions.note,
      actor: actors.username,
    })
    .from(transactions)
    .innerJoin(users, eq(users.id, transactions.userId))
    .leftJoin(actors, eq(actors.id, transactions.actorId))
    .where(where)
    .orderBy(desc(transactions.createdAt), desc(transactions.id))
    .limit(limit)
    .offset(offset);

  return rows.map((row): TxRow => ({ ...row, createdAt: row.createdAt.toISOString() }));
}

export async function transactionTotals(where: SQL | undefined) {
  const [totals] = await db
    .select({
      total: sql<number>`count(*)::int`,
      credit: sql<number>`coalesce(sum(${transactions.amount}) filter (where ${transactions.amount} > 0), 0)::int`,
      debit: sql<number>`coalesce(sum(${transactions.amount}) filter (where ${transactions.amount} < 0), 0)::int`,
    })
    .from(transactions)
    .innerJoin(users, eq(users.id, transactions.userId))
    .where(where);
  return totals;
}

/** Correlated sub-queries are written against the literal table names on purpose. */
export const memberColumns = {
  id: users.id,
  username: users.username,
  fullName: users.fullName,
  firstName: users.firstName,
  lastName: users.lastName,
  email: users.email,
  tcKimlikNo: users.tcKimlikNo,
  birthDate: users.birthDate,
  phone: users.phone,
  balance: users.balance,
  status: users.status,
  createdAt: users.createdAt,
  lastLoginAt: users.lastLoginAt,
  tickets: sql<number>`(select coalesce(sum(case when cardinality(tickets.cells) > 0 then cardinality(tickets.cells) else 1 end), 0)::int from tickets where tickets.user_id = users.id)`,
  won: sql<number>`(select coalesce(sum(transactions.amount), 0)::int from transactions where transactions.user_id = users.id and transactions.type = 'prize')`,
};

export function toRoundRow(round: Round, winner: string | null, now = Date.now()): RoundRow {
  const sales = round.soldCount * round.price;
  const payout = round.winnerUserId ? round.prize : 0;
  return {
    id: round.id,
    status: round.status,
    phase: phaseAt(now, {
      selectionEndsAt: round.selectionEndsAt.getTime(),
      drawAt: round.drawAt.getTime(),
      endsAt: round.endsAt.getTime(),
      status: round.status,
      purchaseOpen: round.purchaseOpenedAt !== null,
    }),
    purchaseOpen: round.purchaseOpenedAt !== null,
    startedAt: round.startedAt.toISOString(),
    endsAt: round.endsAt.toISOString(),
    winningCell: round.winningCell,
    winner,
    soldCount: round.soldCount,
    capacity: round.capacity ?? CELL_COUNT,
    sales,
    payout,
    difference: sales - payout,
  };
}

export function selectRoundsWithWinner() {
  return db
    .select({ round: rounds, winner: users.username })
    .from(rounds)
    .leftJoin(users, eq(users.id, rounds.winnerUserId));
}
