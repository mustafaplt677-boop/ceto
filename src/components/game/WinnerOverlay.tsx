"use client";

import { Trophy } from "lucide-react";
import { useEffect, useState } from "react";
import { formatNumber } from "@/lib/format";
import { consolationPayouts, consolationTotalFor, PAYOUT_PLACE_LABELS } from "@/lib/payouts";
import type { Celebration } from "./useGameState";

const CONFETTI = Array.from({ length: 70 }, (_, i) => ({
  left: (i * 37) % 100,
  delay: ((i * 13) % 20) / 10,
  drift: ((i * 29) % 160) - 80,
  color: ["#d4af37", "#e9cf7a", "#d6322b", "#d4af37", "#fff1b8"][i % 5],
  width: 6 + (i % 4) * 2,
}));

/** Five second draw reveal: spinning numbers, then the result and any consolation payouts. */
export function WinnerOverlay({
  result,
  duration,
  myName,
  onClose,
}: {
  result: Celebration;
  duration: number;
  myName: string | null;
  onClose: () => void;
}) {
  const [shown, setShown] = useState(1);
  const [revealed, setRevealed] = useState(false);
  const outcome = result.outcome ?? (result.winner ? "winner" : "no_winner");
  const fullHit = outcome === "winner" && !!result.winner;
  const consolation = consolationPayouts(result.payouts ?? []);
  const myConsolation = consolationTotalFor(result.payouts ?? [], myName);
  const isMe = fullHit && result.winner === myName;

  useEffect(() => {
    const max = Math.max(1, result.capacity);
    const spin = window.setInterval(() => setShown(1 + Math.floor(Math.random() * max)), 70);
    const reveal = window.setTimeout(
      () => {
        window.clearInterval(spin);
        setShown(result.cell);
        setRevealed(true);
      },
      Math.min(1_400, duration * 0.35),
    );
    const close = window.setTimeout(onClose, duration);
    return () => {
      window.clearInterval(spin);
      window.clearTimeout(reveal);
      window.clearTimeout(close);
    };
  }, [result.cell, result.capacity, duration, onClose]);

  return (
    <div
      role="dialog"
      aria-label="Çekiliş sonucu"
      className="fixed inset-0 z-[60] flex items-center justify-center overflow-hidden bg-black/90 p-4"
      onClick={onClose}
    >
      {revealed && fullHit && (
        <div className="pointer-events-none absolute inset-0" aria-hidden>
          {CONFETTI.map((c, i) => (
            <span
              key={i}
              className="confetti"
              style={
                {
                  left: `${c.left}%`,
                  width: c.width,
                  background: c.color,
                  animationDelay: `${c.delay}s`,
                  "--drift": `${c.drift}px`,
                } as React.CSSProperties
              }
            />
          ))}
        </div>
      )}
      <div className="relative w-full max-w-md text-center">
        <p className="eyebrow">El #{result.roundId} · {fullHit ? "Tam İsabet" : "Çekiliş Sonucu"}</p>
        <div
          className={`mx-auto my-5 grid h-48 w-48 place-items-center rounded-full border-4 bg-panel ${
            revealed ? (fullHit ? "winner-ring border-alert" : "border-line") : "border-gold"
          }`}
        >
          {revealed && !fullHit ? (
            <span className="animate-pop px-4 font-display text-2xl font-black leading-tight text-ink/85">
              Tam İsabet
              <br />
              Çıkmadı
            </span>
          ) : (
            <span
              key={revealed ? "final" : "spin"}
              className={`font-display text-6xl font-black tabular-nums ${revealed ? "animate-pop text-gold" : "text-ink/70"}`}
            >
              {shown}
            </span>
          )}
        </div>
        {revealed && !fullHit && (
          <p className="text-sm font-bold text-ink/65">
            Çekilen kare: <span className="text-2xl font-black text-gold tabular-nums">{result.cell}</span>
          </p>
        )}
        <div className="mt-3 min-h-32" aria-live="assertive">
          {revealed &&
            (fullHit ? (
              <div className="animate-pop">
                <p className="flex items-center justify-center gap-2 font-display text-3xl font-black text-alert">
                  <Trophy size={28} aria-hidden />
                  {isMe ? "TEBRİKLER!" : "KAZANAN"}
                </p>
                <p className="mt-1 text-3xl font-extrabold text-gold">{result.winner}</p>
                <p className="mt-1 text-lg font-bold">+{formatNumber(result.prize)} kredi</p>
              </div>
            ) : outcome === "consolation" ? (
              <div className="animate-pop">
                <p className="font-display text-2xl font-black text-gold">Teselli İkramiyesi Dağılımı</p>
                <p className="mt-1 text-[11px] font-bold uppercase tracking-wide text-ink/60">
                  En yakın tahminler · Tam isabet çıkmadı
                </p>
                {consolation.length ? (
                  <ul className="mt-3 space-y-1.5 text-left">
                    {consolation.map((payout, index) => (
                      <li
                        key={`${payout.place}-${payout.cell}-${payout.username}-${index}`}
                        className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 rounded-md border px-3 py-2 text-sm ${
                          payout.username === myName ? "border-gold bg-gold/15" : "border-line bg-panel/70"
                        }`}
                      >
                        <span className="min-w-0 truncate">
                          <span className="font-extrabold text-gold">{PAYOUT_PLACE_LABELS[payout.place]}</span>{" "}
                          <strong>{payout.username}</strong>:
                        </span>
                        <span className="shrink-0 tabular-nums">
                          <strong className="text-gold">{payout.cell}</strong> numara ·{" "}
                          <strong>+{formatNumber(payout.amount)} kredi</strong>
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-3 text-sm text-ink/70">Teselli ikramiyesi dağıtılamadı.</p>
                )}
                {myConsolation > 0 && (
                  <p className="mt-2 text-sm font-extrabold text-gold">
                    Size ödenen teselli ikramiyesi: +{formatNumber(myConsolation)} kredi
                  </p>
                )}
              </div>
            ) : (
              <div className="animate-pop">
                <p className="font-display text-2xl font-black text-ink">Kazanan Yok</p>
                <p className="mt-2 text-sm text-ink/70">Çıkan kare bu elde satılmadı; tam isabet çıkmadı.</p>
              </div>
            ))}
        </div>
        <div className="mx-auto h-1 w-40 overflow-hidden rounded bg-line/50" aria-hidden>
          <div className="h-full origin-left bg-gold" style={{ animation: `shrink ${duration}ms linear both` }} />
        </div>
      </div>
    </div>
  );
}
