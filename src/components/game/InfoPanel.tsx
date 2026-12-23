"use client";

import { ExternalLink, Info, Trophy } from "lucide-react";
import type { WinnerEntry } from "@/lib/types";

export function InfoPanel({
  infoUrl,
  rules,
  myCells,
  winners,
  loggedIn,
}: {
  infoUrl: string;
  rules: string[];
  myCells: number[];
  winners: WinnerEntry[];
  loggedIn: boolean;
}) {
  return (
    <div className="space-y-4">
      <section className="panel p-4">
        <h2 className="flex items-center gap-2 font-display text-lg font-bold text-gold">
          <Info size={18} aria-hidden /> Bilgilendirme
        </h2>
        {rules.length ? (
          <ul className="mt-3 space-y-2 text-[13px] leading-snug text-ink/85">
            {rules.map((rule, index) => (
              <li key={`${index}-${rule}`} className="flex gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 bg-gold" aria-hidden />
                {rule}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-ink/55">Henüz bilgilendirme kuralı eklenmedi.</p>
        )}
        {infoUrl && (
          <a href={infoUrl} target="_blank" rel="noopener noreferrer" className="btn btn-outline mt-4 w-full">
            Detaylı Bilgilendirme <ExternalLink size={14} />
          </a>
        )}
      </section>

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
            {loggedIn ? "Henüz kare almadınız." : "Karelerinizi görmek için giriş yapın."}
          </p>
        )}
      </section>

      <section className="panel p-4">
        <h2 className="eyebrow flex items-center gap-1.5">
          <Trophy size={13} aria-hidden /> Son Kazananlar
        </h2>
        {winners.length ? (
          <ul className="mt-2 divide-y divide-line/50 text-sm">
            {winners.map((w) => (
              <li key={w.roundId} className="flex items-center justify-between gap-2 py-1.5">
                <span className="truncate font-bold text-gold">{w.username}</span>
                <span className="shrink-0 text-xs text-ink/60 tabular-nums">
                  El #{w.roundId} · Kare <span className="font-bold text-alert">{w.cell}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-ink/55">Henüz kazanan yok.</p>
        )}
      </section>
    </div>
  );
}
