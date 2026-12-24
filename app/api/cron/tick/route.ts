import { handle } from "@/lib/api";
import { ensureBootstrap } from "@/lib/bootstrap";
import { getLatestRound, syncRounds } from "@/lib/game";
import { getTickerState } from "@/lib/ticker";

export const dynamic = "force-dynamic";

/**
 * Safety-net endpoint for Vercel Cron or an external scheduler.
 * Protected by CRON_SECRET (Vercel sends "Authorization: Bearer <CRON_SECRET>" automatically).
 */
export async function GET(request: Request) {
  return handle(async () => {
    const secret = process.env.CRON_SECRET;
    if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
      return Response.json({ error: "Yetkisiz." }, { status: 401 });
    }
    await ensureBootstrap();
    await syncRounds();
    const round = await getLatestRound();
    return {
      ok: true,
      at: Date.now(),
      ticker: getTickerState(),
      round: round ? { id: round.id, status: round.status } : null,
    };
  });
}
