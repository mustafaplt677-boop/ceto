import { asc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { supportMessages, supportThreads, users } from "@/db/schema";
import { handle, positiveInt, readBody, requireAdmin, text } from "@/lib/api";
import type { SupportStatus } from "@/lib/constants";
import { ApiError } from "@/lib/errors";
import { logEvent } from "@/lib/logs";
import { broadcast } from "@/lib/realtime";
import type { SupportMessageRow, SupportThreadDetail, SupportThreadRow } from "@/lib/types";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

const STATUSES: SupportStatus[] = ["open", "answered", "closed"];

async function threadId(context: Context) {
  const id = positiveInt((await context.params).id);
  if (!id) throw new ApiError(404, "Destek talebi bulunamadı.");
  return id;
}

async function loadDetail(id: number): Promise<SupportThreadDetail> {
  const [thread] = await db
    .select({
      id: supportThreads.id,
      userId: supportThreads.userId,
      username: users.username,
      subject: supportThreads.subject,
      status: supportThreads.status,
      adminUnread: supportThreads.adminUnread,
      userUnread: supportThreads.userUnread,
      lastMessageAt: supportThreads.lastMessageAt,
      createdAt: supportThreads.createdAt,
      lastMessage: sql<string | null>`(select m.body from support_messages m where m.thread_id = support_threads.id order by m.id desc limit 1)`,
    })
    .from(supportThreads)
    .innerJoin(users, eq(users.id, supportThreads.userId))
    .where(eq(supportThreads.id, id));
  if (!thread) throw new ApiError(404, "Destek talebi bulunamadı.");

  const messages = await db
    .select({
      id: supportMessages.id,
      threadId: supportMessages.threadId,
      senderRole: supportMessages.senderRole,
      senderUsername: users.username,
      body: supportMessages.body,
      createdAt: supportMessages.createdAt,
    })
    .from(supportMessages)
    .leftJoin(users, eq(users.id, supportMessages.senderId))
    .where(eq(supportMessages.threadId, id))
    .orderBy(asc(supportMessages.id));

  const threadRow: SupportThreadRow = {
    id: thread.id,
    userId: thread.userId,
    username: thread.username,
    subject: thread.subject,
    status: thread.status,
    adminUnread: 0,
    userUnread: thread.userUnread,
    lastMessage: thread.lastMessage,
    lastMessageAt: thread.lastMessageAt.toISOString(),
    createdAt: thread.createdAt.toISOString(),
  };
  return {
    thread: threadRow,
    messages: messages.map(
      (m): SupportMessageRow => ({
        id: m.id,
        threadId: m.threadId,
        senderRole: m.senderRole,
        senderUsername: m.senderRole === "admin" ? (m.senderUsername ?? "Destek") : m.senderUsername,
        body: m.body,
        createdAt: m.createdAt.toISOString(),
      }),
    ),
  };
}

/** Thread detail; opening it marks the thread as read for admins. */
export async function GET(_request: Request, context: Context) {
  return handle(async () => {
    await requireAdmin();
    const id = await threadId(context);
    const detail = await loadDetail(id);
    if (detail.thread.adminUnread !== 0) {
      await db.update(supportThreads).set({ adminUnread: 0 }).where(eq(supportThreads.id, id));
    }
    return detail;
  });
}

/** Body: { action: "reply", body } | { action: "status", status } */
export async function POST(request: Request, context: Context) {
  return handle(async () => {
    const payload = await readBody(request);
    const admin = await requireAdmin();
    const id = await threadId(context);

    if (payload.action === "reply") {
      const body = text(payload.body, 1000);
      if (!body) throw new ApiError(400, "Mesaj yazın.");
      await db.transaction(async (tx) => {
        const [thread] = await tx.select().from(supportThreads).where(eq(supportThreads.id, id)).for("update");
        if (!thread) throw new ApiError(404, "Destek talebi bulunamadı.");
        if (thread.status === "closed") {
          throw new ApiError(409, "Kapalı destek talebine yanıt yazılamaz. Önce durumu açık yapın.");
        }
        const now = new Date();
        await tx.insert(supportMessages).values({
          threadId: id,
          senderRole: "admin",
          senderId: admin.id,
          body,
        });
        await tx
          .update(supportThreads)
          .set({
            status: "answered",
            adminUnread: 0,
            userUnread: thread.userUnread + 1,
            lastMessageAt: now,
            updatedAt: now,
          })
          .where(eq(supportThreads.id, id));
      });
    } else if (payload.action === "status") {
      const status = payload.status;
      if (typeof status !== "string" || !STATUSES.includes(status as SupportStatus)) {
        throw new ApiError(400, "Geçersiz durum.");
      }
      const [thread] = await db.select().from(supportThreads).where(eq(supportThreads.id, id));
      if (!thread) throw new ApiError(404, "Destek talebi bulunamadı.");
      await db
        .update(supportThreads)
        .set({
          status: status as SupportStatus,
          adminUnread: 0,
          userUnread: status === "closed" ? 0 : thread.userUnread,
          updatedAt: new Date(),
        })
        .where(eq(supportThreads.id, id));
      await logEvent({
        userId: admin.id,
        username: admin.username,
        actorRole: "admin",
        category: "support",
        action: "support_status_changed",
        description: `${admin.username}, #${id} numaralı destek talebinin durumunu "${status}" olarak değiştirdi.`,
        meta: { threadId: id, status },
      });
    } else {
      throw new ApiError(400, "Geçersiz işlem.");
    }

    await broadcast("admin", "refresh", {});
    return loadDetail(id);
  });
}
