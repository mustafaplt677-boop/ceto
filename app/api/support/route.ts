import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { supportMessages, supportThreads } from "@/db/schema";
import { handle, positiveInt, readBody, requireUser, text } from "@/lib/api";
import { normalizeAvatar } from "@/lib/avatars";
import { ApiError } from "@/lib/errors";
import { logEvent } from "@/lib/logs";
import { broadcast } from "@/lib/realtime";
import type { MemberSupportData, SessionUser, SupportMessageRow, SupportThreadDetail, SupportThreadRow } from "@/lib/types";

export const dynamic = "force-dynamic";

async function loadThreads(user: SessionUser): Promise<SupportThreadDetail[]> {
  const threads = await db
    .select({
      id: supportThreads.id,
      userId: supportThreads.userId,
      subject: supportThreads.subject,
      status: supportThreads.status,
      adminUnread: supportThreads.adminUnread,
      userUnread: supportThreads.userUnread,
      lastMessageAt: supportThreads.lastMessageAt,
      createdAt: supportThreads.createdAt,
      lastMessage: sql<string | null>`(select m.body from support_messages m where m.thread_id = support_threads.id and coalesce((to_jsonb(m)->>'is_internal')::boolean, false) = false order by m.id desc limit 1)`,
    })
    .from(supportThreads)
    .where(eq(supportThreads.userId, user.id))
    .orderBy(desc(supportThreads.lastMessageAt), desc(supportThreads.id))
    .limit(30);
  if (!threads.length) return [];

  const messages = await db
    .select({
      id: supportMessages.id,
      threadId: supportMessages.threadId,
      senderRole: supportMessages.senderRole,
      body: supportMessages.body,
      internal: sql<boolean>`coalesce((to_jsonb(support_messages)->>'is_internal')::boolean, false)`,
      createdAt: supportMessages.createdAt,
    })
    .from(supportMessages)
    .where(inArray(supportMessages.threadId, threads.map((t) => t.id)))
    .orderBy(asc(supportMessages.id));

  return threads.map((t) => {
    const thread: SupportThreadRow = {
      id: t.id,
      userId: t.userId,
      username: user.username,
      nickname: user.nickname,
      avatar: normalizeAvatar(user.avatar),
      subject: t.subject,
      status: t.status,
      adminUnread: t.adminUnread,
      userUnread: t.userUnread,
      lastMessage: t.lastMessage,
      lastMessageAt: t.lastMessageAt.toISOString(),
      createdAt: t.createdAt.toISOString(),
    };
    return {
      thread,
      messages: messages
        .filter((m) => m.threadId === t.id && !m.internal)
        .map(
          (m): SupportMessageRow => ({
            id: m.id,
            threadId: m.threadId,
            senderRole: m.senderRole,
            senderUsername: m.senderRole === "member" ? user.username : null,
            body: m.body,
            internal: false,
            createdAt: m.createdAt.toISOString(),
          }),
        ),
    };
  });
}

/** The member's support threads with messages; opening this endpoint marks replies as read. */
export async function GET(request: Request) {
  return handle(async () => {
    const user = await requireUser();
    if (user.role !== "member") throw new ApiError(403, "Canlı destek üye hesapları içindir.");

    const params = new URL(request.url).searchParams;
    if (params.get("summary") === "1") {
      const [row] = await db
        .select({ unread: sql<number>`coalesce(sum(${supportThreads.userUnread}), 0)::int` })
        .from(supportThreads)
        .where(eq(supportThreads.userId, user.id));
      return { unread: row?.unread ?? 0 };
    }

    const threads = await loadThreads(user);
    if (threads.some((t) => t.thread.userUnread > 0)) {
      await db
        .update(supportThreads)
        .set({ userUnread: 0 })
        .where(and(eq(supportThreads.userId, user.id), sql`${supportThreads.userUnread} > 0`));
    }
    const data: MemberSupportData = {
      threads: threads.map((t) => ({ thread: { ...t.thread, userUnread: 0 }, messages: t.messages })),
      unread: 0,
    };
    return data;
  });
}

/** Body: { action: "create", subject, message } | { action: "message", threadId, body } | { action: "close", threadId } */
export async function POST(request: Request) {
  return handle(async () => {
    const payload = await readBody(request);
    const user = await requireUser();
    if (user.role !== "member") throw new ApiError(403, "Canlı destek üye hesapları içindir.");

    if (payload.action === "create") {
      const subject = text(payload.subject, 100);
      const message = text(payload.message, 1000);
      if (subject.length < 3) throw new ApiError(400, "Konu en az 3 karakter olmalı.");
      if (!message) throw new ApiError(400, "Mesaj yazın.");

      const threadId = await db.transaction(async (tx) => {
        const now = new Date();
        const [thread] = await tx
          .insert(supportThreads)
          .values({
            userId: user.id,
            subject,
            status: "open",
            adminUnread: 1,
            userUnread: 0,
            lastMessageAt: now,
            updatedAt: now,
          })
          .returning({ id: supportThreads.id });
        await tx.insert(supportMessages).values({
          threadId: thread.id,
          senderRole: "member",
          senderId: user.id,
          body: message,
        });
        return thread.id;
      });
      await logEvent({
        userId: user.id,
        username: user.username,
        actorRole: "member",
        category: "support",
        action: "support_ticket_created",
        description: `${user.username} #${threadId} numaralı destek talebini oluşturdu: ${subject}`,
      });
      await broadcast("admin", "refresh", {});
      return { threadId };
    }

    if (payload.action === "message") {
      const threadId = positiveInt(payload.threadId);
      const body = text(payload.body, 1000);
      if (!threadId) throw new ApiError(400, "Geçersiz destek talebi.");
      if (!body) throw new ApiError(400, "Mesaj yazın.");

      await db.transaction(async (tx) => {
        const [thread] = await tx
          .select()
          .from(supportThreads)
          .where(and(eq(supportThreads.id, threadId), eq(supportThreads.userId, user.id)))
          .for("update");
        if (!thread) throw new ApiError(404, "Destek talebi bulunamadı.");
        if (thread.status === "closed") {
          throw new ApiError(409, "Bu destek talebi kapatılmış. Yeni bir talep oluşturun.");
        }
        const now = new Date();
        await tx.insert(supportMessages).values({
          threadId,
          senderRole: "member",
          senderId: user.id,
          body,
        });
        await tx
          .update(supportThreads)
          .set({
            status: "open",
            adminUnread: thread.adminUnread + 1,
            userUnread: 0,
            lastMessageAt: now,
            updatedAt: now,
          })
          .where(eq(supportThreads.id, threadId));
      });
      await broadcast("admin", "refresh", {});
      return { ok: true };
    }

    if (payload.action === "close") {
      const threadId = positiveInt(payload.threadId);
      if (!threadId) throw new ApiError(400, "Geçersiz destek talebi.");
      const [thread] = await db
        .select()
        .from(supportThreads)
        .where(and(eq(supportThreads.id, threadId), eq(supportThreads.userId, user.id)));
      if (!thread) throw new ApiError(404, "Destek talebi bulunamadı.");
      if (thread.status !== "closed") {
        await db
          .update(supportThreads)
          .set({ status: "closed", userUnread: 0, updatedAt: new Date() })
          .where(eq(supportThreads.id, threadId));
      }
      await broadcast("admin", "refresh", {});
      return { ok: true };
    }

    throw new ApiError(400, "Geçersiz işlem.");
  });
}
