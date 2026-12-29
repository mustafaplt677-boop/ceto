"use client";

import { ChevronLeft, ChevronRight, Trophy } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { displayName } from "@/lib/avatars";
import { formatDateTime, formatNumber, istanbulDay, maskUsername } from "@/lib/format";
import { PAYOUT_PLACE_LABELS } from "@/lib/payouts";
import type { WinnerEntry } from "@/lib/types";
import { UserAvatar } from "../UserAvatar";

function timeLabel(at: number) {
  if (!at) return "";
  const date = new Date(at);
  const [day, time] = formatDateTime(at).split(" ");
  return istanbulDay(date) === istanbulDay(new Date()) ? `Bugün ${time ?? ""}` : `${day ?? ""} ${time ?? ""}`;
}

/** Horizontal, scrollable winners feed on the home page. */
export function InfoPanel({
  winners,
  todayWon,
  myName,
}: {
  winners: WinnerEntry[];
  todayWon: number;
  myName: string | null;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });

  const updateEdges = useCallback(() => {
    const el = listRef.current;
    if (!el) return;
    const left = el.scrollLeft > 4;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setEdges((previous) => (previous.left === left && previous.right === right ? previous : { left, right }));
  }, []);

  useEffect(() => {
    updateEdges();
    const el = listRef.current;
    if (!el) return;
    el.addEventListener("scroll", updateEdges, { passive: true });
    window.addEventListener("resize", updateEdges);
    return () => {
      el.removeEventListener("scroll", updateEdges);
      window.removeEventListener("resize", updateEdges);
    };
  }, [updateEdges, winners.length]);

  function scroll(direction: -1 | 1) {
    const el = listRef.current;
    if (!el) return;
    el.scrollBy({ left: direction * Math.max(260, el.clientWidth * 0.72), behavior: "smooth" });
  }

  return (
    <section id="son-kazananlar" className="home-winners scroll-mt-24" aria-label="Son kazananlar">
      <div className="home-winners-head">
        <h2 className="home-section-title">
          <Trophy size={18} aria-hidden /> Son Kazananlar
        </h2>
        <span className="home-today-badge" title="Bugün toplam kazanılan kredi">
          Bugün: {formatNumber(todayWon)} kredi
        </span>
      </div>
      {winners.length ? (
        <div className="home-winners-carousel">
          <button
            type="button"
            className="home-carousel-arrow left"
            onClick={() => scroll(-1)}
            disabled={!edges.left}
            aria-label="Önceki kazananlar"
            title="Önceki kazananlar"
          >
            <ChevronLeft size={20} aria-hidden />
          </button>
          <div
            ref={listRef}
            className="home-winners-track"
            aria-label="Son kazananlar, yatay kaydırarak tümünü görebilirsiniz"
            tabIndex={0}
          >
            {winners.map((w, index) => {
              const consolation = w.place !== "full";
              const winnerLabel = maskUsername(displayName(w.nickname, w.username));
              const mine = !!myName && w.username === myName;
              return (
                <article
                  key={`${w.roundId}-${w.place}-${w.username}-${w.cell}-${index}`}
                  className={`home-winner-card ${mine ? "is-mine" : ""}`}
                >
                  <span className="home-winner-avatar">
                    <UserAvatar avatar={w.avatar} size={58} />
                  </span>
                  <div className="home-winner-name" title={winnerLabel}>
                    {winnerLabel}
                    {mine && <span className="home-winner-you">Siz</span>}
                  </div>
                  <div className="home-winner-amount">
                    +{formatNumber(w.prize)} <span>₺</span>
                  </div>
                  <div className="home-winner-type">
                    {consolation ? `Teselli · ${PAYOUT_PLACE_LABELS[w.place]}` : "Tam İsabet"}
                    {w.cell > 0 && (
                      <>
                        {" · "}
                        <strong>Kare {w.cell}</strong>
                      </>
                    )}
                  </div>
                  <div className="home-winner-time">
                    El #{w.roundId}
                    {w.at > 0 && <> · {timeLabel(w.at)}</>}
                  </div>
                </article>
              );
            })}
          </div>
          <button
            type="button"
            className="home-carousel-arrow right"
            onClick={() => scroll(1)}
            disabled={!edges.right}
            aria-label="Sonraki kazananlar"
            title="Sonraki kazananlar"
          >
            <ChevronRight size={20} aria-hidden />
          </button>
        </div>
      ) : (
        <p className="home-winners-empty">Henüz kazanan yok. İlk kazanan sen ol!</p>
      )}
    </section>
  );
}
