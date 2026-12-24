import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { clientIp, handle, rateLimit, readBody, text } from "@/lib/api";
import { createSession } from "@/lib/auth";
import { ensureBootstrap } from "@/lib/bootstrap";
import { ApiError } from "@/lib/errors";
import { normalizeAvatar } from "@/lib/avatars";
import { logEvent } from "@/lib/logs";
import { verifyPassword } from "@/lib/password";

export async function POST(request: Request) {
  return handle(async () => {
    const body = await readBody(request);
    const usernameKey = text(body.username, 40).toLowerCase();
    const password = typeof body.password === "string" ? body.password.slice(0, 100) : "";
    if (!usernameKey || !password) throw new ApiError(400, "Kullanıcı adı ve şifre girin.");
    rateLimit(`login:${clientIp(request)}:${usernameKey}`, 10, 5 * 60_000);

    await ensureBootstrap();
    const [user] = await db.select().from(users).where(eq(users.usernameKey, usernameKey));
    if (!user || !(await verifyPassword(password, user.passwordHash))) {
      throw new ApiError(401, "Kullanıcı adı veya şifre hatalı.");
    }
    if (user.status !== "active") {
      throw new ApiError(403, "Hesabınız dondurulmuş. Yönetici ile iletişime geçin.");
    }

    await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));
    await createSession(user.id);
    await logEvent({
      userId: user.id,
      username: user.username,
      actorRole: user.role === "admin" ? "admin" : "member",
      category: "auth",
      action: user.role === "admin" ? "admin_login" : "member_login",
      description:
        user.role === "admin" ? `Yönetici ${user.username} giriş yaptı.` : `Üye ${user.username} giriş yaptı.`,
    });
    return {
      user: {
        id: user.id,
        username: user.username,
        fullName: user.fullName,
        nickname: user.nickname,
        avatar: normalizeAvatar(user.avatar),
        role: user.role,
        balance: user.balance,
      },
    };
  });
}
