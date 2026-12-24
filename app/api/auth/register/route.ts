import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { clientIp, handle, rateLimit, readBody, text } from "@/lib/api";
import { createSession } from "@/lib/auth";
import { ensureBootstrap } from "@/lib/bootstrap";
import { cleanNickname, normalizeAvatar } from "@/lib/avatars";
import { ApiError } from "@/lib/errors";
import { logEvent } from "@/lib/logs";
import { hashPassword } from "@/lib/password";
import {
  normalizeTrMobile,
  parseBirthDate,
  validateBirthDate,
  validateEmail,
  validateNamePart,
  validateNickname,
  validatePassword,
  validateTcKimlikNo,
  validateUsername,
} from "@/lib/validation";

export async function POST(request: Request) {
  return handle(async () => {
    const body = await readBody(request);
    const username = text(body.username, 40);
    const password = typeof body.password === "string" ? body.password.slice(0, 100) : "";
    const firstName = text(body.firstName, 60).replace(/\s+/g, " ");
    const lastName = text(body.lastName, 60).replace(/\s+/g, " ");
    const email = text(body.email, 254).toLowerCase();
    const fullName = `${firstName} ${lastName}`.trim() || username;
    const nickname = cleanNickname(typeof body.nickname === "string" ? body.nickname.slice(0, 60) : "");
    const avatar = normalizeAvatar(body.avatar);
    const phone = normalizeTrMobile(text(body.phone, 30));
    const tcKimlikNo = text(body.tcKimlikNo, 20).replace(/\s+/g, "");
    const birthDateRaw = text(body.birthDate, 20);
    const birthDate = birthDateRaw ? parseBirthDate(birthDateRaw) : null;

    const problem =
      validateUsername(username) ??
      validateNamePart(firstName, "Ad") ??
      validateNamePart(lastName, "Soyad") ??
      validateNickname(nickname ?? "") ??
      validateEmail(email) ??
      validatePassword(password) ??
      (phone ? null : "Geçerli bir cep telefonu numarası girin (+90 5XX XXX XX XX).") ??
      validateTcKimlikNo(tcKimlikNo) ??
      validateBirthDate(birthDateRaw);
    if (problem || !phone) throw new ApiError(400, problem ?? "Geçersiz bilgi.");
    rateLimit(`register:${clientIp(request)}`, 20, 10 * 60_000);

    await ensureBootstrap();
    const [user] = await db
      .insert(users)
      .values({
        username,
        usernameKey: username.toLowerCase(),
        nickname,
        avatar,
        passwordHash: await hashPassword(password),
        fullName,
        firstName: firstName || null,
        lastName: lastName || null,
        email,
        tcKimlikNo: tcKimlikNo || null,
        birthDate,
        phone,
        lastLoginAt: new Date(),
      })
      .onConflictDoNothing()
      .returning();
    if (!user) {
      const [byUsername] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.usernameKey, username.toLowerCase()))
        .limit(1);
      if (byUsername) throw new ApiError(409, "Bu kullanıcı adı zaten kullanılıyor.");
      const [byEmail] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
      if (byEmail) throw new ApiError(409, "Bu e-posta adresi zaten kayıtlı.");
      throw new ApiError(409, "Bu kullanıcı adı zaten kullanılıyor.");
    }

    await createSession(user.id);
    await logEvent({
      userId: user.id,
      username: user.username,
      actorRole: "member",
      category: "member",
      action: "member_registered",
      description: `Yeni üye kaydı: ${user.username}${nickname ? ` (rumuz: ${nickname})` : ""} (${user.fullName}).`,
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
