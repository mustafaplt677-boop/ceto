import { handle, positiveInt, readBody, requireUser } from "@/lib/api";
import { ApiError } from "@/lib/errors";
import { joinRound } from "@/lib/game";

/** Body: { roundId }. Registers the member for the round ("Oyuna Katıl"); free of charge. */
export async function POST(request: Request) {
  return handle(async () => {
    const body = await readBody(request);
    const user = await requireUser();
    const roundId = positiveInt(body.roundId);
    if (!roundId) throw new ApiError(400, "Geçersiz el numarası.");
    return joinRound(user.id, roundId);
  });
}
