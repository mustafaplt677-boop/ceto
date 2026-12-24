import { assertClientRequest, handle } from "@/lib/api";
import { destroySession, getSessionUser } from "@/lib/auth";
import { logEvent } from "@/lib/logs";

export async function POST(request: Request) {
  return handle(async () => {
    assertClientRequest(request);
    const user = await getSessionUser();
    await destroySession();
    if (user) {
      await logEvent({
        userId: user.id,
        username: user.username,
        actorRole: user.role === "admin" ? "admin" : "member",
        category: "auth",
        action: user.role === "admin" ? "admin_logout" : "member_logout",
        description: `${user.role === "admin" ? "Yönetici" : "Üye"} ${user.username} çıkış yaptı.`,
      });
    }
  });
}
