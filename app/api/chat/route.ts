import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { chatGroupMembers, chatGroups, chatMessageRecipients, chatMessages, users } from "@/db/schema";
import { handle, positiveInt, rateLimit, readBody, requireUser } from "@/lib/api";
import { cleanNickname, displayName, normalizeAvatar } from "@/lib/avatars";
import { isChatSetupError, resultRows, touchChatPresence } from "@/lib/chat";
import { ApiError } from "@/lib/errors";
import { broadcast } from "@/lib/realtime";
import type { ChatAudience, ChatMessageRow, ChatResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

const MAX_BODY = 300;
const PAGE_SIZE = 80;
const MAX_RECIPIENTS = 50;

type RawChatRow = {
  id: number;
  user_id: number;
  username: string;
  nickname: string | null;
  avatar: string | null;
  body: string;
  created_at: Date | string;
  audience: string | null;
  group_id: number | null;
  group_name: string | null;
  recipients: string[] | null;
};

function toAudience(value: unknown): ChatAudience {
  return value === "direct" || value === "group" ? value : "all";
}

function toIso(value: Date | string) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

function toMessage(row: RawChatRow): ChatMessageRow {
  return {
    id: Number(row.id),
    userId: Number(row.user_id),
    username: String(row.username),
    nickname: cleanNickname(row.nickname),
    avatar: normalizeAvatar(row.avatar),
    body: String(row.body),
    createdAt: toIso(row.created_at),
    audience: toAudience(row.audience),
    groupId: row.group_id !== null && row.group_id !== undefined ? Number(row.group_id) : null,
    groupName: row.group_name ?? null,
    recipients: Array.isArray(row.recipients) ? row.recipients.map(String) : [],
  };
}

/** Messages visible to the caller: public, direct to them, or group they belong to. */
export async function GET(request: Request) {
  return handle(async () => {
    const user = await requireUser();
    if (user.role !== "member") throw new ApiError(403, "Sohbet üye hesapları içindir.");

    const after = positiveInt(new URL(request.url).searchParams.get("after")) ?? 0;
    try {
      await touchChatPresence(user.id);
      const rowsRaw = await db.execute(sql`
        select
          m.id, m.user_id, u.username, u.nickname, u.avatar, m.body, m.created_at, m.audience, m.group_id, g.name as group_name,
          (select coalesce(
              json_agg(coalesce(nullif(btrim(ru.nickname), ''), ru.username)
                order by coalesce(nullif(btrim(ru.nickname), ''), ru.username)),
              '[]'::json)
             from public.chat_message_recipients cr
             join public.users ru on ru.id = cr.user_id
            where cr.message_id = m.id) as recipients
        from public.chat_messages m
        join public.users u on u.id = m.user_id
        left join public.chat_groups g on g.id = m.group_id
        where (
            m.user_id = ${user.id}
            or m.audience = 'all'
            or (m.audience = 'direct' and exists (
              select 1 from public.chat_message_recipients cr
              where cr.message_id = m.id and cr.user_id = ${user.id}
            ))
            or (m.audience = 'group' and exists (
              select 1 from public.chat_group_members gm
              where gm.group_id = m.group_id and gm.user_id = ${user.id}
            ))
          )
          ${after > 0 ? sql`and m.id > ${after}` : sql``}
        order by m.id ${after > 0 ? sql`asc` : sql`desc`}
        limit ${PAGE_SIZE}
      `);

      const rows = resultRows<RawChatRow>(rowsRaw);
      if (after === 0) rows.reverse();
      const messages = rows.map(toMessage);
      const data: ChatResponse = {
        messages,
        latestId: messages.length ? messages[messages.length - 1].id : after,
      };
      return data;
    } catch (error) {
      if (isChatSetupError(error)) {
        const data: ChatResponse = { messages: [], latestId: 0, setupRequired: true };
        return data;
      }
      throw error;
    }
  });
}

/**
 * Body: { body, audience?: "all" | "direct" | "group", recipientIds?: number[], groupId?: number }.
 * `direct` sends only to selected members, `group` to a group the caller belongs to.
 */
export async function POST(request: Request) {
  return handle(async () => {
    const payload = await readBody(request);
    const user = await requireUser();
    if (user.role !== "member") throw new ApiError(403, "Sohbet üye hesapları içindir.");
    rateLimit(`chat:${user.id}`, 20, 15_000);

    const raw = typeof payload.body === "string" ? payload.body.replace(/\u0000/g, "").trim() : "";
    if (!raw) throw new ApiError(400, "Mesaj yazın.");
    if (raw.length > MAX_BODY) throw new ApiError(400, `Mesaj en fazla ${MAX_BODY} karakter olabilir.`);

    let audience: ChatAudience = "all";
    if (payload.audience !== undefined) {
      if (payload.audience !== "all" && payload.audience !== "direct" && payload.audience !== "group") {
        throw new ApiError(400, "Geçersiz sohbet hedefi.");
      }
      audience = payload.audience;
    }

    try {
      let recipientIds: number[] = [];
      let recipientNames: string[] = [];
      let groupId: number | null = null;
      let groupName: string | null = null;

      if (audience === "direct") {
        const rawIds = Array.isArray(payload.recipientIds) ? payload.recipientIds : [];
        recipientIds = [];
        for (const value of rawIds) {
          const id = positiveInt(value);
          if (id && id !== user.id && !recipientIds.includes(id)) recipientIds.push(id);
        }
        if (recipientIds.length === 0) throw new ApiError(400, "En az bir alıcı seçin.");
        if (recipientIds.length > MAX_RECIPIENTS) {
          throw new ApiError(400, `En fazla ${MAX_RECIPIENTS} alıcı seçilebilir.`);
        }
        const found = await db
          .select({ id: users.id, username: users.username, nickname: users.nickname })
          .from(users)
          .where(and(inArray(users.id, recipientIds), eq(users.role, "member"), eq(users.status, "active")));
        if (found.length !== recipientIds.length) {
          throw new ApiError(400, "Seçilen kullanıcılardan bazıları uygun değil.");
        }
        recipientNames = found.map((row) => displayName(row.nickname, row.username));
      } else if (audience === "group") {
        groupId = positiveInt(payload.groupId);
        if (!groupId) throw new ApiError(400, "Grup seçin.");
        const [membership] = await db
          .select({ name: chatGroups.name })
          .from(chatGroupMembers)
          .innerJoin(chatGroups, eq(chatGroups.id, chatGroupMembers.groupId))
          .where(and(eq(chatGroupMembers.groupId, groupId), eq(chatGroupMembers.userId, user.id)))
          .limit(1);
        if (!membership) throw new ApiError(404, "Grup bulunamadı veya üyesi değilsiniz.");
        groupName = membership.name;
      }

      const inserted = await db.transaction(async (tx) => {
        const [message] = await tx
          .insert(chatMessages)
          .values({ userId: user.id, body: raw, audience, groupId })
          .returning({ id: chatMessages.id, createdAt: chatMessages.createdAt });
        if (recipientIds.length > 0) {
          await tx
            .insert(chatMessageRecipients)
            .values(recipientIds.map((recipientId) => ({ messageId: message.id, userId: recipientId })));
        }
        return message;
      });

      await broadcast("chat", "refresh", {});
      const message: ChatMessageRow = {
        id: inserted.id,
        userId: user.id,
        username: user.username,
        nickname: user.nickname,
        avatar: user.avatar,
        body: raw,
        createdAt: toIso(inserted.createdAt),
        audience,
        groupId,
        groupName,
        recipients: recipientNames,
      };
      return { ok: true, message };
    } catch (error) {
      if (isChatSetupError(error)) {
        throw new ApiError(503, "Sohbet veritabanı kurulumu tamamlanmamış. Yönetici sohbet migration'ını çalıştırmalı.");
      }
      throw error;
    }
  });
}
