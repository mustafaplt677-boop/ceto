import { and, asc, eq, gt, ilike, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { handle, pageParams, requireAdmin } from "@/lib/api";
import { likePattern, memberColumns } from "@/lib/queries";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(async () => {
    await requireAdmin();
    const params = new URL(request.url).searchParams;
    const { page, pageSize, offset } = pageParams(params);

    const conditions: (SQL | undefined)[] = [eq(users.role, "member")];
    const q = params.get("q")?.trim().slice(0, 60);
    if (q) {
      const pattern = likePattern(q);
      conditions.push(
        or(
          ilike(users.username, pattern),
          ilike(users.fullName, pattern),
          ilike(users.phone, pattern),
          ilike(users.email, pattern),
        ),
      );
    }
    const status = params.get("status");
    if (status === "active" || status === "suspended") conditions.push(eq(users.status, status));
    const balance = params.get("balance");
    if (balance === "positive") conditions.push(gt(users.balance, 0));
    if (balance === "zero") conditions.push(eq(users.balance, 0));
    const where = and(...conditions);

    const sortable = {
      username: sql`users.username_key`,
      fullName: sql`users.full_name`,
      balance: sql`users.balance`,
      tickets: memberColumns.tickets,
      won: memberColumns.won,
      createdAt: sql`users.created_at`,
      lastLoginAt: sql`users.last_login_at`,
    };
    const sort = params.get("sort") as keyof typeof sortable;
    const column = Object.hasOwn(sortable, sort) ? sortable[sort] : sortable.createdAt;
    const direction = params.get("dir") === "asc" ? sql`asc` : sql`desc`;

    const [rows, [{ total }]] = await Promise.all([
      db
        .select(memberColumns)
        .from(users)
        .where(where)
        .orderBy(sql`${column} ${direction} nulls last`, asc(users.id))
        .limit(pageSize)
        .offset(offset),
      db.select({ total: sql<number>`count(*)::int` }).from(users).where(where),
    ]);

    return { rows, total, page, pageSize };
  });
}
