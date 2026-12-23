import { db } from "@/db";
import { users } from "@/db/schema";
import { clientIp, handle, rateLimit, readBody, text } from "@/lib/api";
import { createSession } from "@/lib/auth";
import { ensureBootstrap } from "@/lib/bootstrap";
import { ApiError } from "@/lib/errors";
import { logEvent } from "@/lib/logs";
import { hashPassword } from "@/lib/password";
import {
  normalizePhone,
  validateFullName,
  validatePassword,
  validateUsername,
} from "@/lib/validation";

export async function POST(request: Request) {
  return handle(async () => {
    const body = await readBody(request);
    const username = text(body.username, 40);
    const password = typeof body.password === "string" ? body.password.slice(0, 100) : "";
    const fullName = text(body.fullName, 80).replace(/\s+/g, " ");
    const phone = normalizePhone(text(body.phone, 30));

    const problem =
      validateUsername(username) ??
      validatePassword(password) ??
      validateFullName(fullName) ??
      (phone ? null : "Geçerli bir telefon numarası girin.");
    if (problem || !phone) throw new ApiError(400, problem ?? "Geçersiz bilgi.");
    rateLimit(`register:${clientIp(request)}`, 20, 10 * 60_000);

    await ensureBootstrap();
    const [user] = await db
      .insert(users)
      .values({
        username,
        usernameKey: username.toLowerCase(),
        passwordHash: await hashPassword(password),
        fullName,
        phone,
        lastLoginAt: new Date(),
      })
      .onConflictDoNothing()
      .returning();
    if (!user) throw new ApiError(409, "Bu kullanıcı adı zaten kullanılıyor.");

    await createSession(user.id);
    await logEvent({
      userId: user.id,
      username: user.username,
      actorRole: "member",
      category: "member",
      action: "member_registered",
      description: `Yeni üye kaydı: ${user.username} (${user.fullName}).`,
    });
    return {
      user: {
        id: user.id,
        username: user.username,
        fullName: user.fullName,
        role: user.role,
        balance: user.balance,
      },
    };
  });
}
