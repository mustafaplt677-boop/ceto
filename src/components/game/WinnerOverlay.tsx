"use client";

import { Crown } from "lucide-react";
import { useEffect, useState, type CSSProperties } from "react";
import { formatNumber } from "@/lib/format";
import { consolationPayouts, consolationTotalFor, PAYOUT_PLACE_LABELS } from "@/lib/payouts";
import type { Celebration } from "./useGameState";

const CONFETTI = Array.from({ length: 70 }, (_, i) => ({
  left: (i * 37) % 100,
  delay: ((i * 13) % 20) / 10,
  drift: ((i * 29) % 160) - 80,
  color: ["#ffd23f", "#ffe566", "#ff8f86", "#39d5ff", "#c9b6ff"][i % 5],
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
      className="wt-result-overlay"
      onClick={onClose}
    >
      {revealed && fullHit && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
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
                } as CSSProperties
              }
            />
          ))}
        </div>
      )}
      <div className="result-card" onClick={(e) => e.stopPropagation()}>
        <Crown size={30} className="result-crown" aria-hidden />
        <p className="result-kicker">
          El #{result.roundId} · {fullHit ? "Tam İsabet" : "Çekiliş Sonucu"}
        </p>
        {revealed && !fullHit ? (
          <div className="result-nohit animate-pop">
            <b>Tam İsabet Çıkmadı</b>
            <span>
              Çekilen kare: <strong>{result.cell}</strong>
            </span>
          </div>
        ) : (
          <b key={revealed ? "final" : "spin"} className={`result-num ${revealed ? "animate-pop" : "is-spin"}`}>
            {shown}
          </b>
        )}
        <div className="result-body" aria-live="assertive">
          {revealed &&
            (fullHit ? (
              <div className="animate-pop">
                <span>{isMe ? "TEBRİKLER!" : "Kazanan"}</span>
                <strong className="result-winner">{result.winner}</strong>
                <p className="result-prize">+{formatNumber(result.prize)} kredi</p>
              </div>
            ) : outcome === "consolation" ? (
              <div className="animate-pop">
                <p className="result-title">Teselli İkramiyesi Dağılımı</p>
                <p className="result-sub">En yakın tahminler · Tam isabet çıkmadı</p>
                {consolation.length ? (
                  <ul className="result-list">
                    {consolation.map((payout, index) => (
                      <li
                        key={`${payout.place}-${payout.cell}-${payout.username}-${index}`}
                        className={payout.username === myName ? "is-mine" : undefined}
                      >
                        <span className="min-w-0 truncate">
                          <em>{PAYOUT_PLACE_LABELS[payout.place]}</em> <strong>{payout.username}</strong>:
                        </span>
                        <span className="shrink-0 tabular-nums">
                          <strong>{payout.cell}</strong> numara · <strong>+{formatNumber(payout.amount)} kredi</strong>
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="result-sub">Teselli ikramiyesi dağıtılamadı.</p>
                )}
                {myConsolation > 0 && (
                  <p className="result-mine">Size ödenen teselli ikramiyesi: +{formatNumber(myConsolation)} kredi</p>
                )}
              </div>
            ) : (
              <div className="animate-pop">
                <p className="result-title">Kazanan Yok</p>
                <p className="result-sub">Çıkan kare bu elde satılmadı; tam isabet çıkmadı.</p>
              </div>
            ))}
        </div>
        <div className="result-shrink" aria-hidden>
          <span style={{ animation: `shrink ${duration}ms linear both` }} />
        </div>
      </div>
    </div>
  );
}
