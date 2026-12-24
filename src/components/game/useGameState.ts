"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useSession } from "@/components/providers";
import { useRealtime } from "@/components/useRealtime";
import { api } from "@/lib/client";
import type { GameStateResponse, RoundOutcome, RoundPayout } from "@/lib/types";

export type Celebration = {
  roundId: number;
  cell: number;
  outcome: RoundOutcome | null;
  winner: string | null;
  prize: number;
  capacity: number;
  payouts: RoundPayout[];
};

type Snapshot = Pick<
  GameStateResponse,
  "running" | "infoUrl" | "rules" | "maintenance" | "assistant" | "round" | "winners" | "todayWon" | "lastCancelled"
>;

/** Current server time, re-read every `step` milliseconds. */
export function useServerClock(serverNow: () => number, step = 250) {
  const subscribe = useCallback(
    (notify: () => void) => {
      const id = window.setInterval(notify, step);
      return () => window.clearInterval(id);
    },
    [step],
  );
  return useSyncExternalStore(
    subscribe,
    () => Math.floor(serverNow() / step) * step,
    () => 0,
  );
}

/** Polls the server for the round, newly sold squares and the signed-in user. */
export function useGameState(onDrawn: (result: Celebration, remainingMs: number) => void) {
  const { getVersion, syncMe } = useSession();
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [owners, setOwners] = useState<ReadonlyMap<number, string>>(new Map());
  const [offline, setOffline] = useState(false);

  const offset = useRef(0);
  const cursor = useRef({ round: 0, since: 0 });
  const celebrated = useRef(0);
  const onDrawnRef = useRef(onDrawn);
  const pollRef = useRef<() => void>(() => {});
  useEffect(() => {
    onDrawnRef.current = onDrawn;
  });

  const serverNow = useCallback(() => Date.now() + offset.current, []);

  useEffect(() => {
    let timer = 0;
    let stopped = false;
    let inFlight = false;
    let again = false;

    async function poll() {
      if (inFlight) {
        again = true;
        return;
      }
      inFlight = true;
      window.clearTimeout(timer);
      const version = getVersion();
      const { round: knownRound, since } = cursor.current;
      const sentAt = Date.now();
      let delay = 2_000;

      try {
        const data = await api<GameStateResponse>(`/api/state?round=${knownRound}&since=${since}`);
        if (stopped) return;
        offset.current = data.now - (sentAt + Date.now()) / 2;

        if (data.full) {
          setOwners(new Map(data.tickets.map(([, cell, name]) => [cell, name])));
        } else if (data.tickets.length) {
          setOwners((previous) => {
            const next = new Map(previous);
            for (const [, cell, name] of data.tickets) next.set(cell, name);
            return next;
          });
        }
        cursor.current = {
          round: data.round?.id ?? 0,
          since: typeof data.ticketCursor === "number" ? data.ticketCursor : since,
        };
        setSnapshot({
          running: data.running,
          infoUrl: data.infoUrl,
          rules: data.rules,
          maintenance: data.maintenance,
          assistant: data.assistant,
          round: data.round,
          winners: data.winners,
          todayWon: data.todayWon ?? 0,
          lastCancelled: data.lastCancelled,
        });
        syncMe(data.me, version);
        setOffline(false);

        const round = data.round;
        if (round?.status === "drawn" && round.winningCell && celebrated.current !== round.id) {
          celebrated.current = round.id;
          onDrawnRef.current(
            {
              roundId: round.id,
              cell: round.winningCell,
              outcome: round.outcome,
              winner: round.winner,
              prize: round.prize,
              capacity: round.capacity,
              payouts: round.payouts,
            },
            round.endsAt - data.now,
          );
        }
        // Ask again right when the draw is due so that the result shows without delay.
        if (round?.status === "open") {
          const untilDraw = round.drawAt - data.now;
          if (untilDraw > 0 && untilDraw < delay) delay = untilDraw + 60;
        }
      } catch {
        setOffline(true);
        delay = 4_000;
      } finally {
        inFlight = false;
      }

      if (document.hidden) delay = 10_000;
      if (!stopped) timer = window.setTimeout(poll, again ? 0 : delay);
      again = false;
    }

    const onVisible = () => {
      if (!document.hidden) poll();
    };
    pollRef.current = poll;
    document.addEventListener("visibilitychange", onVisible);
    poll();

    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [getVersion, syncMe]);

  const refresh = useCallback(() => pollRef.current(), []);
  useRealtime("game", "refresh", refresh);

  const markOwned = useCallback((roundId: number, cells: number[], username: string, participants?: number) => {
    if (cursor.current.round !== roundId) return;
    setOwners((previous) => {
      const next = new Map(previous);
      for (const cell of cells) next.set(cell, username);
      return next;
    });
    if (participants !== undefined) {
      setSnapshot((current) =>
        current && current.round && current.round.id === roundId
          ? { ...current, round: { ...current.round, participants: Math.max(current.round.participants, participants) } }
          : current,
      );
    }
  }, []);

  return { snapshot, owners, offline, serverNow, refresh, markOwned };
}
