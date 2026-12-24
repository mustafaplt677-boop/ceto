import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { chatFavorites, chatGroupMembers, chatGroups, users } from "@/db/schema";
import { handle, positiveInt, rateLimit, readBody, requireUser } from "@/lib/api";
import { cleanNickname, normalizeAvatar } from "@/lib/avatars";
import { isChatSetupError, resultRows, touchChatPresence } from "@/lib/chat";
import { ApiError } from "@/lib/errors";
import { broadcast } from "@/lib/realtime";
import type { ChatContacts, ChatGroupOption, ChatUserOption } from "@/lib/types";

export const dynamic = "force-dynamic";

const ACTIVE_WINDOW = "2 minutes";
const MAX_GROUP_MEMBERS = 30;

type UserRow = {
  id: number;
  username: string;
  nickname: string | null;
  avatar: string | null;
  active: boolean;
  favorite: boolean;
};

type GroupRow = {
  id: number;
  name: string;
  owner_id: number;
  members: { id: number; username: string; nickname: string | null; avatar: string | null }[] | null;
};

function parseMemberIds(value: unknown) {
  if (!Array.isArray(value)) return [];
  const ids: number[] = [];
  for (const item of value) {
    const id = positiveInt(item);
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

/** Selectable users (recently active or favorited) plus the caller's groups. */
export async function GET() {
  return handle(async () => {
    const user = await requireUser();
    if (user.role !== "member") throw new ApiError(403, "Sohbet üye hesapları içindir.");

    try {
      await touchChatPresence(user.id);
      const [usersRaw, groupsRaw] = await Promise.all([
        db.execute(sql`
          select
            u.id,
            u.username,
            u.nickname,
            u.avatar,
            (p.last_seen_at is not null and p.last_seen_at >= now() - interval '${sql.raw(ACTIVE_WINDOW)}') as active,
            (f.favorite_user_id is not null) as favorite
          from public.users u
          left join public.chat_presence p on p.user_id = u.id
          left join public.chat_favorites f
            on f.user_id = ${user.id} and f.favorite_user_id = u.id
          where u.role = 'member'
            and u.status = 'active'
            and u.id <> ${user.id}
            and (
              (p.last_seen_at is not null and p.last_seen_at >= now() - interval '${sql.raw(ACTIVE_WINDOW)}')
              or f.favorite_user_id is not null
            )
          order by
            (f.favorite_user_id is not null) desc,
            (p.last_seen_at is not null and p.last_seen_at >= now() - interval '${sql.raw(ACTIVE_WINDOW)}') desc,
            u.username asc
          limit 100
        `),
        db.execute(sql`
          select
            g.id,
            g.name,
            g.owner_id,
            (select coalesce(
                json_agg(json_build_object(
                  'id', u.id,
                  'username', u.username,
                  'nickname', u.nickname,
                  'avatar', u.avatar
                ) order by u.username),
                '[]'::json)
               from public.chat_group_members gm
               join public.users u on u.id = gm.user_id
              where gm.group_id = g.id) as members
          from public.chat_groups g
          join public.chat_group_members mine on mine.group_id = g.id and mine.user_id = ${user.id}
          order by g.id desc
          limit 30
        `),
      ]);

      const options: ChatUserOption[] = resultRows<UserRow>(usersRaw).map((row) => ({
        id: Number(row.id),
        username: String(row.username),
        nickname: cleanNickname(row.nickname),
        avatar: normalizeAvatar(row.avatar),
        active: Boolean(row.active),
        favorite: Boolean(row.favorite),
      }));
      const groups: ChatGroupOption[] = resultRows<GroupRow>(groupsRaw).map((row) => ({
        id: Number(row.id),
        name: String(row.name),
        ownerId: Number(row.owner_id),
        members: Array.isArray(row.members)
          ? row.members.map((member) => ({
              id: Number(member.id),
              username: String(member.username),
              nickname: cleanNickname(member.nickname),
              avatar: normalizeAvatar(member.avatar),
            }))
          : [],
      }));

      const data: ChatContacts = { users: options, groups };
      return data;
    } catch (error) {
      if (isChatSetupError(error)) {
        const data: ChatContacts = { users: [], groups: [], setupRequired: true };
        return data;
      }
      throw error;
    }
  });
}

/**
 * Body:
 *  { action: "favorite", userId, favorite?: boolean }
 *  { action: "create_group", name, memberIds: number[] }
 */
export async function POST(request: Request) {
  return handle(async () => {
    const payload = await readBody(request);
    const user = await requireUser();
    if (user.role !== "member") throw new ApiError(403, "Sohbet üye hesapları içindir.");

    try {
      if (payload.action === "favorite") {
        const targetId = positiveInt(payload.userId);
        if (!targetId || targetId === user.id) throw new ApiError(400, "Geçersiz kullanıcı.");
        const [target] = await db
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.id, targetId), eq(users.role, "member"), eq(users.status, "active")));
        if (!target) throw new ApiError(404, "Kullanıcı bulunamadı.");

        if (payload.favorite === false) {
          await db
            .delete(chatFavorites)
            .where(and(eq(chatFavorites.userId, user.id), eq(chatFavorites.favoriteUserId, targetId)));
        } else {
          await db
            .insert(chatFavorites)
            .values({ userId: user.id, favoriteUserId: targetId })
            .onConflictDoNothing();
        }
        return { ok: true };
      }

      if (payload.action === "create_group") {
        const name = typeof payload.name === "string" ? payload.name.trim().slice(0, 41) : "";
        if (name.length < 2 || name.length > 40) {
          throw new ApiError(400, "Grup adı 2-40 karakter olmalı.");
        }
        const rawIds = parseMemberIds(payload.memberIds).filter((id) => id !== user.id);
        if (rawIds.length === 0) throw new ApiError(400, "Gruba en az bir üye ekleyin.");
        if (rawIds.length > MAX_GROUP_MEMBERS) {
          throw new ApiError(400, `Gruba en fazla ${MAX_GROUP_MEMBERS} üye eklenebilir.`);
        }
        const found = await db
          .select({ id: users.id })
          .from(users)
          .where(and(inArray(users.id, rawIds), eq(users.role, "member"), eq(users.status, "active")));
        if (found.length !== rawIds.length) {
          throw new ApiError(400, "Seçilen üyelerden bazıları uygun değil.");
        }
        rateLimit(`chat-group:${user.id}`, 5, 60_000);

        const group = await db.transaction(async (tx) => {
          const [created] = await tx
            .insert(chatGroups)
            .values({ ownerId: user.id, name })
            .returning({ id: chatGroups.id, name: chatGroups.name, ownerId: chatGroups.ownerId });
          await tx
            .insert(chatGroupMembers)
            .values([user.id, ...rawIds].map((memberId) => ({ groupId: created.id, userId: memberId })));
          return created;
        });
        await broadcast("chat", "refresh", {});
        return { ok: true, group };
      }

      throw new ApiError(400, "Geçersiz işlem.");
    } catch (error) {
      if (isChatSetupError(error)) {
        throw new ApiError(503, "Sohbet veritabanı kurulumu tamamlanmamış. Yönetici sohbet migration'ını çalıştırmalı.");
      }
      throw error;
    }
  });
}
