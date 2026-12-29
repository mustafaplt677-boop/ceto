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

/** Winners strip at the bottom of the home stage: horizontally scrollable winner cards. */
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
    el.scrollBy({ left: direction * 520, behavior: "smooth" });
  }

  return (
    <section id="son-kazananlar" className="card winners" aria-label="Son kazananlar">
      <h2>
        <Trophy size={18} aria-hidden /> Son
        <br />
        Kazananlar
      </h2>
      <span className="today" title="Bugün toplam kazanılan kredi">
        Bugün
        <b>{formatNumber(todayWon)}₺</b>
      </span>
      <button
        type="button"
        className="arrow"
        onClick={() => scroll(-1)}
        disabled={!edges.left}
        aria-label="Önceki kazananlar"
        title="Önceki kazananlar"
      >
        <ChevronLeft size={16} aria-hidden />
      </button>
      <div
        ref={listRef}
        className="track"
        aria-label="Son kazananlar, yatay kaydırarak tümünü görebilirsiniz"
        tabIndex={0}
      >
        {winners.length === 0 && <p>İlk çekilişin ardından kazananlar burada görünecek.</p>}
        {winners.map((w, index) => {
          const consolation = w.place !== "full";
          const winnerLabel = maskUsername(displayName(w.nickname, w.username));
          const mine = !!myName && w.username === myName;
          const typeLabel = consolation ? `Teselli · ${PAYOUT_PLACE_LABELS[w.place]}` : "Tam İsabet";
          return (
            <article
              key={`${w.roundId}-${w.place}-${w.username}-${w.cell}-${index}`}
              className={mine ? "is-mine" : undefined}
              title={`${winnerLabel} · ${typeLabel}${w.cell > 0 ? ` · Kare ${w.cell}` : ""}`}
            >
              <UserAvatar avatar={w.avatar} size={28} className="wt-winner-avatar" />
              <span>
                {winnerLabel}
                {mine && <i>Siz</i>}
                <b>+{formatNumber(w.prize)}₺</b>
                <small>
                  #{w.roundId} · {w.at > 0 ? timeLabel(w.at) : "—"} · {typeLabel}
                </small>
              </span>
            </article>
          );
        })}
      </div>
      <button
        type="button"
        className="arrow"
        onClick={() => scroll(1)}
        disabled={!edges.right}
        aria-label="Sonraki kazananlar"
        title="Sonraki kazananlar"
      >
        <ChevronRight size={16} aria-hidden />
      </button>
    </section>
  );
}
