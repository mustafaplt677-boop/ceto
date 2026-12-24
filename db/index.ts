import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool, type PoolConfig } from "pg";

const globalForDb = globalThis as typeof globalThis & {
  __arenaNextJsPostgresqlPool?: Pool;
  __woltTombalaDb?: NodePgDatabase;
};

function stripParam(connectionString: string, name: string): string {
  return connectionString
    .replace(new RegExp(`([?&])${name}=[^&]*&`, "i"), "$1")
    .replace(new RegExp(`[?&]${name}=[^&]*$`, "i"), "")
    .replace(/[?&]$/, "");
}

function poolConfig(databaseUrl: string): PoolConfig {
  const sslMode = /[?&]sslmode=([^&]*)/i.exec(databaseUrl)?.[1]?.toLowerCase();
  const connectionString = stripParam(stripParam(databaseUrl, "ssl"), "sslmode");
  return {
    connectionString,
    // pg 8.20 verifies the server certificate for `sslmode=require`, but Supabase's pooler
    // chain is signed by Supabase's own CA, which Node does not trust ("self-signed
    // certificate in certificate chain"). Own the TLS setting instead of relying on sslmode.
    ssl: sslMode === "disable" ? false : { rejectUnauthorized: false },
    // Serverless instances run side by side, so keep each pool tiny to stay well inside the
    // Supabase pooler's client limit; idle connections are released instead of held frozen.
    max: 2,
    idleTimeoutMillis: 5_000,
    allowExitOnIdle: true,
    connectionTimeoutMillis: 10_000,
  };
}

function connect(): NodePgDatabase {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is required");
  let pool = globalForDb.__arenaNextJsPostgresqlPool;
  if (!pool) {
    pool = new Pool(poolConfig(databaseUrl));
    // The pooler closes idle connections on its own; without a listener that error would
    // surface as an uncaught exception and fail the whole function invocation.
    pool.on("error", (error) => console.error("[db] idle client error:", error.message));
    globalForDb.__arenaNextJsPostgresqlPool = pool;
  }
  return drizzle(pool);
}

function instance(): NodePgDatabase {
  return (globalForDb.__woltTombalaDb ??= connect());
}

/**
 * Connected on first use rather than at import time, so `next build` never needs DATABASE_URL.
 * Serverless functions still require it at runtime; every query throws a clear error without it.
 */
export const db: NodePgDatabase = new Proxy({} as NodePgDatabase, {
  get(_target, prop) {
    const target = instance();
    const value = Reflect.get(target, prop, target);
    return typeof value === "function" ? value.bind(target) : value;
  },
});
