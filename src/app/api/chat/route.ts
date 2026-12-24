import { asc, desc, eq, gt } from "drizzle-orm";
import { db } from "@/db";
import { chatMessages, users } from "@/db/schema";
import { handle, positiveInt, rateLimit, readBody, requireUser } from "@/lib/api";
import { ApiError } from "@/lib/errors";
import { broadcast } from "@/lib/realtime";
import type { ChatMessageRow, ChatResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

const MAX_BODY = 300;
const PAGE_SIZE = 80;

type Row = {
  id: number;
  userId: number;
  username: string;
  body: string;
  createdAt: Date;
};

const toMessage = (row: Row): ChatMessageRow => ({
  id: row.id,
  userId: row.userId,
  username: row.username,
  body: row.body,
  createdAt: row.createdAt.toISOString(),
});

/** Member chat feed. `after` returns only newer messages; without it the last 80 are sent. */
export async function GET(request: Request) {
  return handle(async () => {
    const user = await requireUser();
    if (user.role !== "member") throw new ApiError(403, "Sohbet üye hesapları içindir.");

    const after = positiveInt(new URL(request.url).searchParams.get("after")) ?? 0;
    const base = db
      .select({
        id: chatMessages.id,
        userId: chatMessages.userId,
        username: users.username,
        body: chatMessages.body,
        createdAt: chatMessages.createdAt,
      })
      .from(chatMessages)
      .innerJoin(users, eq(users.id, chatMessages.userId));

    const rows: Row[] = after
      ? await base.where(gt(chatMessages.id, after)).orderBy(asc(chatMessages.id)).limit(PAGE_SIZE)
      : (await base.orderBy(desc(chatMessages.id)).limit(PAGE_SIZE)).reverse();

    const messages = rows.map(toMessage);
    const data: ChatResponse = {
      messages,
      latestId: rows.length ? rows[rows.length - 1].id : after,
    };
    return data;
  });
}

/** Body: { body } — posts a member chat message. */
export async function POST(request: Request) {
  return handle(async () => {
    const payload = await readBody(request);
    const user = await requireUser();
    if (user.role !== "member") throw new ApiError(403, "Sohbet üye hesapları içindir.");
    rateLimit(`chat:${user.id}`, 20, 15_000);

    const raw = typeof payload.body === "string" ? payload.body.replace(/\u0000/g, "").trim() : "";
    if (!raw) throw new ApiError(400, "Mesaj yazın.");
    if (raw.length > MAX_BODY) throw new ApiError(400, `Mesaj en fazla ${MAX_BODY} karakter olabilir.`);

    const [row] = await db
      .insert(chatMessages)
      .values({ userId: user.id, body: raw })
      .returning({
        id: chatMessages.id,
        userId: chatMessages.userId,
        body: chatMessages.body,
        createdAt: chatMessages.createdAt,
      });

    await broadcast("chat", "refresh", {});
    return {
      ok: true,
      message: {
        id: row.id,
        userId: row.userId,
        username: user.username,
        body: row.body,
        createdAt: row.createdAt.toISOString(),
      } satisfies ChatMessageRow,
    };
  });
}
