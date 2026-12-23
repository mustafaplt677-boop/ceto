"use client";

import { Trophy } from "lucide-react";
import { useEffect, useState } from "react";
import { formatNumber } from "@/lib/format";
import type { Celebration } from "./useGameState";

const CONFETTI = Array.from({ length: 70 }, (_, i) => ({
  left: (i * 37) % 100,
  delay: ((i * 13) % 20) / 10,
  drift: ((i * 29) % 160) - 80,
  color: ["#d4af37", "#e9cf7a", "#d6322b", "#d4af37", "#fff1b8"][i % 5],
  width: 6 + (i % 4) * 2,
}));

/** Five second draw reveal: spinning numbers, then the winning square and its owner. */
export function WinnerOverlay({
  result,
  duration,
  isMe,
  onClose,
}: {
  result: Celebration;
  duration: number;
  isMe: boolean;
  onClose: () => void;
}) {
  const [shown, setShown] = useState(1);
  const [revealed, setRevealed] = useState(false);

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
      {revealed && result.winner && (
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
        <p className="eyebrow">El #{result.roundId} · Çıkan Kare</p>
        <div
          className={`mx-auto my-5 grid h-48 w-48 place-items-center rounded-full border-4 bg-panel ${
            revealed ? "winner-ring border-alert" : "border-gold"
          }`}
        >
          <span
            key={revealed ? "final" : "spin"}
            className={`font-display text-6xl font-black tabular-nums ${revealed ? "animate-pop text-gold" : "text-ink/70"}`}
          >
            {shown}
          </span>
        </div>
        <div className="min-h-32" aria-live="assertive">
          {revealed &&
            (result.winner ? (
              <div className="animate-pop">
                <p className="flex items-center justify-center gap-2 font-display text-3xl font-black text-alert">
                  <Trophy size={28} aria-hidden />
                  {isMe ? "TEBRİKLER!" : "KAZANAN"}
                </p>
                <p className="mt-1 text-3xl font-extrabold text-gold">{result.winner}</p>
                <p className="mt-1 text-lg font-bold">+{formatNumber(result.prize)} kredi</p>
              </div>
            ) : (
              <div className="animate-pop">
                <p className="font-display text-3xl font-black text-ink">Kazanan Yok</p>
                <p className="mt-2 text-sm text-ink/70">Çıkan kare bu elde satılmadı.</p>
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
