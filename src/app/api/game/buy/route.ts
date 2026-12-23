import { randomUUID } from "node:crypto";
import { handle, positiveInt, readBody, requireUser } from "@/lib/api";
import { MAX_RANDOM } from "@/lib/constants";
import { ApiError } from "@/lib/errors";
import { purchaseCells, type Choice } from "@/lib/game";

/**
 * Body: { roundId, cell } to buy one square, { roundId, random: n } for random squares.
 * Optional `requestId` makes retries idempotent; generated when the client does not send one.
 */
export async function POST(request: Request) {
  return handle(async () => {
    const body = await readBody(request);
    const user = await requireUser();
    const roundId = positiveInt(body.roundId);
    if (!roundId) throw new ApiError(400, "Geçersiz el numarası.");
    const requestId =
      typeof body.requestId === "string" && body.requestId.trim()
        ? body.requestId.trim().slice(0, 100)
        : randomUUID();

    let choice: Choice;
    if (body.random !== undefined) {
      const random = positiveInt(body.random);
      if (!random || random > MAX_RANDOM) throw new ApiError(400, "Geçersiz kare adedi.");
      choice = { random, requestId };
    } else {
      // Upper bound is the round's dynamic capacity; purchaseCells validates against it.
      const cell = positiveInt(body.cell);
      if (!cell) throw new ApiError(400, "Geçersiz kare.");
      choice = { cell, requestId };
    }

    return purchaseCells(user.id, roundId, choice);
  });
}
