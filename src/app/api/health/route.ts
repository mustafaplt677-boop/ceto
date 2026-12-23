import { sql } from "drizzle-orm";
import { db } from "@/db";

export const dynamic = "force-dynamic";

const REQUIRED_TABLES = [
  "users",
  "sessions",
  "rounds",
  "round_participants",
  "tickets",
  "transactions",
  "round_distributions",
  "settings",
  "info_rules",
  "payment_methods",
  "payment_requests",
  "withdrawal_requests",
  "support_threads",
  "support_messages",
  "system_logs",
] as const;

/** Flattens Drizzle/pg error chains into a short, credential-free diagnostic line. */
function describeDbError(error: unknown): string {
  const parts: string[] = [];
  const seen = new Set<unknown>();
  const collect = (value: unknown, depth: number) => {
    if (!value || typeof value !== "object" || depth > 3 || seen.has(value)) return;
    seen.add(value);
    const record = value as { code?: unknown; message?: unknown; cause?: unknown; errors?: unknown };
    if (typeof record.code === "string" && !parts.includes(record.code)) parts.push(record.code);
    if (typeof record.message === "string" && record.message) parts.push(record.message);
    if (Array.isArray(record.errors)) record.errors.forEach((item) => collect(item, depth + 1));
    collect(record.cause, depth + 1);
  };
  collect(error, 0);
  return parts
    .join(" | ")
    .replace(/postgres(?:ql)?:\/\/\S+/gi, "[redacted]")
    .slice(0, 300);
}

/** Public health probe: connectivity plus the diagnostic codes the deployment guide refers to. */
export async function GET() {
  if (!process.env.DATABASE_URL) {
    return Response.json(
      {
        ok: false,
        code: "missing_database_url",
        hint: "Vercel'de DATABASE_URL değişkenini tanımlayıp yeniden deploy edin.",
      },
      { status: 500 },
    );
  }
  try {
    await db.execute(sql`select 1`);
    const tableList = sql.raw(REQUIRED_TABLES.map((name) => `'${name}'`).join(", "));
    const raw: unknown = await db.execute(
      sql`select coalesce(string_agg(t.name, ', ' order by t.name), '') as missing
          from unnest(array[${tableList}]::text[]) as t(name)
          where to_regclass('public.' || t.name) is null`,
    );
    const rows = Array.isArray(raw)
      ? (raw as Record<string, unknown>[])
      : ((raw as { rows?: Record<string, unknown>[] }).rows ?? []);
    const missing = String(rows[0]?.missing ?? "").trim();
    if (missing) {
      return Response.json(
        {
          ok: false,
          code: "schema_not_migrated",
          missingTables: missing.split(", "),
          hint: "Supabase SQL Editor'de supabase/migrations/20261222000001_revision_schema.sql, 20261222000003_join_phase.sql, 20261222000006_dynamic_capacity_prize_distribution.sql ve 20261223000007_ticket_rpc_join_boxes_payout.sql dosyalarını çalıştırın.",
        },
        { status: 503 },
      );
    }
    const fnRaw: unknown = await db.execute(
      sql`select to_regprocedure('public.buy_boxes(integer, integer, integer[], integer, text)') is not null
             and to_regprocedure('public.distribute_auto_boxes(integer)') is not null as ok`,
    );
    const fnRows = Array.isArray(fnRaw)
      ? (fnRaw as Record<string, unknown>[])
      : ((fnRaw as { rows?: Record<string, unknown>[] }).rows ?? []);
    if (!fnRows[0]?.ok) {
      return Response.json(
        {
          ok: false,
          code: "schema_not_migrated",
          missingFunctions: ["buy_boxes", "distribute_auto_boxes"],
          hint: "Supabase SQL Editor'de supabase/migrations/20261223000007_ticket_rpc_join_boxes_payout.sql dosyasını çalıştırın.",
        },
        { status: 503 },
      );
    }
    return Response.json({ ok: true });
  } catch (error) {
    return Response.json(
      {
        ok: false,
        code: "database_error",
        reason: describeDbError(error),
        hint: "DATABASE_URL değerini kontrol edin (Supabase pooler adresi, kullanıcı adı postgres.<PROJE_REF>, şifre URL-encoded, ?sslmode=require). Ayrıntı için Vercel Runtime Logs.",
      },
      { status: 500 },
    );
  }
}
