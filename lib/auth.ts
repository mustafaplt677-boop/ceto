import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, lt, ne } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { db } from "@/db";
import { sessions, users } from "@/db/schema";
import { normalizeAvatar } from "./avatars";
import type { SessionUser } from "./types";

const COOKIE_NAME = "wt_session";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 7;

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

async function cookieOptions() {
  const proto = (await headers()).get("x-forwarded-proto")?.split(",")[0]?.trim();
  const secure = proto === "https";
  // Behind HTTPS the app may be shown inside a frame, so the cookie has to be sent cross-site.
  // CSRF is covered by the custom request header that every mutation requires.
  return {
    httpOnly: true,
    path: "/",
    secure,
    sameSite: secure ? ("none" as const) : ("lax" as const),
    partitioned: secure,
  };
}

async function currentToken() {
  return (await cookies()).get(COOKIE_NAME)?.value ?? null;
}

export async function createSession(userId: number) {
  const token = randomBytes(32).toString("base64url");
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
  await db.insert(sessions).values({
    tokenHash: hashToken(token),
    userId,
    expiresAt: new Date(Date.now() + MAX_AGE_SECONDS * 1000),
  });
  (await cookies()).set(COOKIE_NAME, token, { ...(await cookieOptions()), maxAge: MAX_AGE_SECONDS });
}

export async function destroySession() {
  const token = await currentToken();
  if (token) await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
  (await cookies()).set(COOKIE_NAME, "", { ...(await cookieOptions()), maxAge: 0 });
}

/** Signs the user out everywhere except the current browser. */
export async function deleteOtherSessions(userId: number) {
  const token = await currentToken();
  await db
    .delete(sessions)
    .where(
      and(eq(sessions.userId, userId), token ? ne(sessions.tokenHash, hashToken(token)) : undefined),
    );
}

function isMissingProfileColumns(error: unknown) {
  const seen = new Set<unknown>();
  let current: unknown = error;
  for (let depth = 0; current && typeof current === "object" && depth < 4; depth += 1) {
    if (seen.has(current)) break;
    seen.add(current);
    const record = current as { code?: unknown; message?: unknown; cause?: unknown };
    if (record.code === "42703") return true;
    if (typeof record.message === "string" && /column .*(nickname|avatar).* does not exist/i.test(record.message)) {
      return true;
    }
    current = record.cause;
  }
  return false;
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const token = await currentToken();
  if (!token) return null;
  const row = await db
    .select({
      id: users.id,
      username: users.username,
      fullName: users.fullName,
      nickname: users.nickname,
      avatar: users.avatar,
      role: users.role,
      balance: users.balance,
      status: users.status,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, new Date())))
    .then((rows) => rows[0])
    .catch(async (error) => {
      // Before the profile migration the lobby must keep working with default profile fields.
      if (!isMissingProfileColumns(error)) throw error;
      const [fallback] = await db
        .select({
          id: users.id,
          username: users.username,
          fullName: users.fullName,
          role: users.role,
          balance: users.balance,
          status: users.status,
        })
        .from(sessions)
        .innerJoin(users, eq(users.id, sessions.userId))
        .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, new Date())));
      return fallback ? { ...fallback, nickname: null, avatar: "bay" as const } : undefined;
    });
  if (!row || row.status !== "active") return null;
  return {
    id: row.id,
    username: row.username,
    fullName: row.fullName,
    nickname: row.nickname,
    avatar: normalizeAvatar(row.avatar),
    role: row.role,
    balance: row.balance,
  };
}
