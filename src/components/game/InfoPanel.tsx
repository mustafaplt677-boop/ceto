"use client";

import { Trophy } from "lucide-react";
import { cleanNickname } from "@/lib/avatars";
import { formatDateTime, formatNumber } from "@/lib/format";
import { PAYOUT_PLACE_LABELS } from "@/lib/payouts";
import type { SessionUser, WinnerEntry } from "@/lib/types";
import { UserAvatar } from "../UserAvatar";
import { ChatPanel } from "./ChatPanel";

type RoundGroup = {
  roundId: number;
  at: number;
  lines: WinnerEntry[];
};

function groupByRound(winners: WinnerEntry[]): RoundGroup[] {
  const groups: RoundGroup[] = [];
  for (const winner of winners) {
    const last = groups[groups.length - 1];
    if (last && last.roundId === winner.roundId) {
      last.lines.push(winner);
    } else {
      groups.push({ roundId: winner.roundId, at: winner.at, lines: [winner] });
    }
  }
  return groups;
}

export function InfoPanel({
  myCells,
  winners,
  todayWon,
  me,
}: {
  myCells: number[];
  winners: WinnerEntry[];
  todayWon: number;
  me: SessionUser | null;
}) {
  const rounds = groupByRound(winners);
  return (
    <div className="space-y-4">
      <section className="panel p-4">
        <h2 className="eyebrow flex justify-between">
          <span>Bu eldeki karelerim</span>
          <span className="text-gold">{myCells.length}</span>
        </h2>
        {myCells.length ? (
          <div className="mt-2 flex max-h-36 flex-wrap gap-1 overflow-y-auto">
            {myCells.map((cell) => (
              <span key={cell} className="rounded bg-gold px-1.5 py-0.5 text-xs font-extrabold text-black tabular-nums">
                {cell}
              </span>
            ))}
          </div>
        ) : (
          <p className="mt-2 text-sm text-ink/55">
            {me ? "Henüz kare almadınız." : "Karelerinizi görmek için giriş yapın."}
          </p>
        )}
      </section>

      {me?.role === "member" && <ChatPanel me={me} />}

      <section className="panel p-4">
        <div className="flex items-start justify-between gap-2">
          <h2 className="eyebrow flex items-center gap-1.5">
            <Trophy size={13} aria-hidden /> Son Kazananlar
          </h2>
          <span
            className="shrink-0 rounded-full border border-gold/40 bg-gold/10 px-2 py-0.5 text-[10px] font-extrabold text-gold tabular-nums"
            title="Bugün toplam kazanılan kredi"
          >
            Bugün: {formatNumber(todayWon)} kredi
          </span>
        </div>
        {rounds.length ? (
          <>
            <div
              className="mt-2 max-h-[400px] space-y-1.5 overflow-y-auto overscroll-contain pr-1"
              aria-label="Son kazananlar, eski ellere kaydırarak görebilirsiniz"
            >
              {rounds.map((round) => (
                <div key={round.roundId} className="rounded-md border border-line/50 bg-black/25 px-2 py-1.5">
                  <div className="flex items-center justify-between gap-2 border-b border-line/40 pb-1">
                    <span className="text-[10px] font-extrabold uppercase tracking-wide text-gold/90">
                      El #{round.roundId}
                    </span>
                    {round.at > 0 && (
                      <span className="shrink-0 text-[9.5px] tabular-nums text-ink/40">
                        {formatDateTime(round.at)}
                      </span>
                    )}
                  </div>
                  <ul className="divide-y divide-line/30">
                    {round.lines.map((w, index) => {
                      const consolation = w.place !== "full";
                      const winnerLabel = cleanNickname(w.nickname) ?? "Oyuncu";
                      return (
                        <li key={`${w.roundId}-${w.place}-${w.username}-${w.cell}-${index}`} className="py-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex min-w-0 items-center gap-1.5">
                              <UserAvatar avatar={w.avatar} size={22} />
                              <span className="truncate font-bold text-gold">{winnerLabel}</span>
                            </span>
                            <span className="shrink-0 text-xs font-extrabold text-gold tabular-nums">
                              +{formatNumber(w.prize)} kredi
                            </span>
                          </div>
                          <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px]">
                            <span className={`font-bold ${consolation ? "text-ink/65" : "text-gold"}`}>
                              {consolation ? `Teselli · ${PAYOUT_PLACE_LABELS[w.place]}` : "Tam İsabet"}
                            </span>
                            {w.cell > 0 && (
                              <span className="shrink-0 text-ink/60 tabular-nums">
                                {"Kare "}
                                <span className="font-bold text-alert">{w.cell}</span>
                              </span>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
            {rounds.length > 5 && (
              <p className="mt-1.5 text-center text-[10px] text-ink/40">
                Son 5 el görünür · eski eller için aşağı kaydırın
              </p>
            )}
          </>
        ) : (
          <p className="mt-2 text-sm text-ink/55">Henüz kazanan yok.</p>
        )}
      </section>
    </div>
  );
}
