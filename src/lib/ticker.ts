import { ensureBootstrap } from "./bootstrap";
import { syncRounds } from "./game";

type TickerState = { lastTickAt: number | null; lastError: string | null };

const globalForTicker = globalThis as typeof globalThis & {
  __woltTicker?: NodeJS.Timeout;
  __woltTickerState?: TickerState;
};

export function getTickerState(): TickerState {
  return globalForTicker.__woltTickerState ?? { lastTickAt: null, lastError: null };
}

/** Keeps rounds moving (cancels, refunds, draws and new rounds) even when nobody has the page open. */
export function startTicker() {
  if (globalForTicker.__woltTicker) return;
  let busy = false;
  globalForTicker.__woltTickerState = { lastTickAt: null, lastError: null };
  globalForTicker.__woltTicker = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      await ensureBootstrap();
      await syncRounds();
      globalForTicker.__woltTickerState = { lastTickAt: Date.now(), lastError: null };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const previous = globalForTicker.__woltTickerState?.lastError;
      if (message !== previous) console.error("[round-engine]", message);
      globalForTicker.__woltTickerState = {
        lastTickAt: globalForTicker.__woltTickerState?.lastTickAt ?? null,
        lastError: message,
      };
    } finally {
      busy = false;
    }
  }, 1_000);
  globalForTicker.__woltTicker.unref?.();
}
