import { unstable_rethrow } from "next/navigation";
import { getSessionUser } from "./auth";
import { CLIENT_HEADER } from "./constants";
import { ApiError } from "./errors";
import { logEvent } from "./logs";

function describeError(error: unknown): string {
  const parts: string[] = [];
  const seen = new Set<unknown>();
  const collect = (value: unknown, depth: number) => {
    if (!value || typeof value !== "object" || depth > 3 || seen.has(value)) return;
    seen.add(value);
    const record = value as { message?: unknown; cause?: unknown; errors?: unknown };
    if (typeof record.message === "string" && record.message) parts.push(record.message);
    if (Array.isArray(record.errors)) for (const item of record.errors) collect(item, depth + 1);
    collect(record.cause, depth + 1);
  };
  collect(error, 0);
  return parts.join(" | ");
}

function isDatabaseUnavailable(error: unknown): boolean {
  return /timeout exceeded when trying to connect|timeout expired|Connection terminated|ECONNRESET|ECONNREFUSED|ENOTFOUND|too many clients|remaining connection slots/i.test(
    describeError(error),
  );
}

/** Wraps a route handler: JSON responses, user-safe errors, no caching. */
export async function handle(fn: () => Promise<unknown>) {
  try {
    const result = await fn();
    if (result instanceof Response) return result;
    return Response.json(result ?? { ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ApiError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    console.error(error);
    // While the pool is unreachable, trying to write the error row only adds another timeout
    // to every failing request. The original error is still logged to the runtime console.
    if (!isDatabaseUnavailable(error)) {
      await logEvent({
        actorRole: "system",
        category: "error",
        action: "api_error",
        description: error instanceof Error ? error.message : String(error),
      });
    }
    return Response.json({ error: "Beklenmeyen bir hata oluştu." }, { status: 500 });
  }
}

export function assertClientRequest(request: Request) {
  if (request.headers.get(CLIENT_HEADER) !== "web") {
    throw new ApiError(403, "Geçersiz istek kaynağı.");
  }
}

export async function readBody(request: Request): Promise<Record<string, unknown>> {
  assertClientRequest(request);
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object") throw new ApiError(400, "Geçersiz istek.");
  return body as Record<string, unknown>;
}

export async function requireUser() {
  const user = await getSessionUser();
  if (!user) throw new ApiError(401, "Oturumunuz sona erdi. Lütfen giriş yapın.");
  return user;
}

export async function requireAdmin() {
  const user = await requireUser();
  if (user.role !== "admin") throw new ApiError(403, "Bu işlem için yönetici yetkisi gerekir.");
  return user;
}

export function text(value: unknown, maxLength = 200) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

export function positiveInt(value: unknown) {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

export function pageParams(params: URLSearchParams, defaultSize = 25) {
  const page = positiveInt(params.get("page")) ?? 1;
  const pageSize = Math.min(positiveInt(params.get("pageSize")) ?? defaultSize, 100);
  return { page, pageSize, offset: (page - 1) * pageSize };
}

export function clientIp(request: Request) {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}

const buckets = new Map<string, { count: number; resetAt: number }>();

/** Small in-memory limiter against password guessing and bulk sign-ups. */
export function rateLimit(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  if (buckets.size > 5_000) {
    for (const [k, b] of buckets) if (b.resetAt < now) buckets.delete(k);
  }
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt < now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }
  bucket.count += 1;
  if (bucket.count > limit) {
    throw new ApiError(429, "Çok fazla deneme yapıldı. Lütfen birkaç dakika sonra tekrar deneyin.");
  }
}
