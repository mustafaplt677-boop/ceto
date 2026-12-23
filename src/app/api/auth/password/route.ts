import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { handle, rateLimit, readBody, requireUser } from "@/lib/api";
import { deleteOtherSessions } from "@/lib/auth";
import { ApiError } from "@/lib/errors";
import { logEvent } from "@/lib/logs";
import { hashPassword, verifyPassword } from "@/lib/password";
import { validatePassword } from "@/lib/validation";

export async function POST(request: Request) {
  return handle(async () => {
    const body = await readBody(request);
    const session = await requireUser();
    rateLimit(`password:${session.id}`, 10, 5 * 60_000);

    const currentPassword = typeof body.currentPassword === "string" ? body.currentPassword : "";
    const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";
    const problem = validatePassword(newPassword);
    if (problem) throw new ApiError(400, problem);

    const [user] = await db.select().from(users).where(eq(users.id, session.id));
    if (!user || !(await verifyPassword(currentPassword, user.passwordHash))) {
      throw new ApiError(400, "Mevcut şifreniz hatalı.");
    }
    await db
      .update(users)
      .set({ passwordHash: await hashPassword(newPassword) })
      .where(eq(users.id, user.id));
    await deleteOtherSessions(user.id);
    await logEvent({
      userId: user.id,
      username: user.username,
      actorRole: user.role === "admin" ? "admin" : "member",
      category: "member",
      action: "password_changed",
      description: `${user.username} şifresini değiştirdi.`,
    });
  });
}
