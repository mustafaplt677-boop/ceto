"use client";

import { Trophy } from "lucide-react";
import { formatNumber } from "@/lib/format";
import { PAYOUT_PLACE_LABELS } from "@/lib/payouts";
import type { SessionUser, WinnerEntry } from "@/lib/types";
import { ChatPanel } from "./ChatPanel";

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
        {winners.length ? (
          <ul className="mt-2 divide-y divide-line/50 text-sm">
            {winners.map((w, index) => {
              const consolation = w.place !== "full";
              return (
                <li key={`${w.roundId}-${w.place}-${w.username}-${w.cell}-${index}`} className="py-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-bold text-gold">{w.username}</span>
                    <span className="shrink-0 text-xs font-extrabold text-gold tabular-nums">
                      +{formatNumber(w.prize)} kredi
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px]">
                    <span className={`font-bold ${consolation ? "text-ink/65" : "text-gold"}`}>
                      {consolation ? `Teselli · ${PAYOUT_PLACE_LABELS[w.place]}` : "Tam İsabet"}
                    </span>
                    <span className="shrink-0 text-ink/60 tabular-nums">
                      El #{w.roundId}
                      {w.cell > 0 && (
                        <>
                          {" · Kare "}
                          <span className="font-bold text-alert">{w.cell}</span>
                        </>
                      )}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-ink/55">Henüz kazanan yok.</p>
        )}
      </section>
    </div>
  );
}
