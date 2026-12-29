"use client";

import { Clock3 } from "lucide-react";
import { phaseAt, PHASE_LABELS, RESULT_MS, SELECTION_MS, WAIT_MS } from "@/lib/constants";
import type { RoundView } from "@/lib/types";
import { useServerClock } from "./useGameState";

type Props = {
  round: RoundView | null;
  running: boolean;
  serverNow: () => number;
  compact?: boolean;
  /** "hero" renders the large home-page countdown; "default" keeps the classic panel look. */
  variant?: "default" | "hero";
};

function clockText(seconds: number) {
  const safe = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const rest = safe % 60;
  return [hours, minutes, rest].map((part) => String(part).padStart(2, "0")).join(":");
}

export function Countdown({ round, running, serverNow, compact = false, variant = "default" }: Props) {
  const now = useServerClock(serverNow);
  const phase = round ? phaseAt(now, round) : null;
  const cancelled = !!round && phase === "cancelled";
  const active = round && phase && phase !== "ended" && phase !== "cancelled" ? round : null;
  const minParticipants = round?.minParticipants ?? 5;
  const participants = round?.participants ?? 0;

  let seconds: number | null = null;
  let label = running ? "Yeni el hazırlanıyor" : "Turlar durduruldu";
  let hint = running ? "Birazdan seçim başlayacak." : "Yönetici turları yeniden başlattığında oyun açılır.";
  let color = "text-ink/50";

  if (cancelled) {
    label = PHASE_LABELS.cancelled;
    hint = "Yeterli katılımcıya ulaşılamadığı için el iptal edildi.";
    color = "text-alert";
  } else if (active && phase) {
    label = PHASE_LABELS[phase];
    if (phase === "selection" && !active.purchaseOpen) {
      if (active.extraJoinEndsAt && active.extraJoinEndsAt > now) {
        // Minimum reached: the extra joining window is running, selection is still locked.
        seconds = Math.max(0, Math.ceil((active.extraJoinEndsAt - now) / 1000));
        label = "Ek Katılım Süresi";
        hint = "Yeni oyuncular hâlâ katılabilir. Süre bitince kare seçimi açılır.";
        color = seconds <= 10 ? "text-alert animate-urgent" : "text-gold";
      } else if (active.extraJoinEndsAt) {
        seconds = 0;
        label = "Seçim Açılıyor";
        hint = "Ek katılım süresi doldu; kare seçimi açılıyor…";
        color = "text-gold";
      } else {
        // Joining phase has no deadline: it lasts until the minimum number of participants joins.
        const remaining = Math.max(0, minParticipants - participants);
        seconds = null;
        label = "Katılım Açık";
        hint =
          remaining > 0
            ? `Katılım açık: "Oyuna Katıl" ile katılın. Başlamak için ${remaining} katılımcı daha gerekli.`
            : "Katılımcı şartı sağlandı; satın alma açılıyor…";
        color = "text-gold";
      }
    } else {
      const end = phase === "selection" ? active.selectionEndsAt : phase === "waiting" ? active.drawAt : active.endsAt;
      seconds = Math.max(0, Math.ceil((end - now) / 1000));
      if (phase === "selection") {
        hint = "Satın alma açıldı! Kareyi ilk tıklayan alır.";
        color = seconds <= 10 ? "text-alert animate-urgent" : "text-gold";
      } else if (phase === "waiting") {
        hint = "Satış kapandı, çekiliş bekleniyor.";
        color = "text-ink";
      } else {
        const outcome = active.outcome ?? (active.winner ? "winner" : "no_winner");
        hint =
          active.status !== "drawn"
            ? "Çekiliş yapılıyor…"
            : outcome === "winner" && active.winner
              ? `Çıkan kare ${active.winningCell} · Tam isabet: ${active.winner}`
              : outcome === "consolation"
                ? `Çıkan kare ${active.winningCell} · Tam isabet çıkmadı · Teselli dağıtıldı`
                : `Çıkan kare ${active.winningCell} · Tam isabet çıkmadı`;
        color = "text-alert";
      }
    }
  }

  if (compact) {
    return (
      <div className="flex items-center gap-2 rounded-md border border-line px-3 py-1" role="timer">
        <span className="eyebrow">{label}</span>
        <span className={`text-xl font-black tabular-nums ${color}`}>{seconds ?? "—"}</span>
      </div>
    );
  }

  if (variant === "hero") {
    return (
      <div className="home-countdown" role="timer" aria-label={`${label} ${seconds ?? ""}`}>
        <span className="home-clock-icon" aria-hidden>
          <Clock3 size={34} />
        </span>
        <div className="min-w-0">
          <div className="home-countdown-label">
            {seconds !== null ? (
              <>
                Kalan Süre <span>{label}</span>
              </>
            ) : (
              <span>{label}</span>
            )}
          </div>
          <div
            className={`home-countdown-time ${seconds === null ? "is-static" : ""} ${color}`}
            aria-live="off"
          >
            {seconds !== null ? clockText(seconds) : label}
          </div>
          <p className="home-countdown-hint" aria-live="polite">
            {hint}
          </p>
        </div>
      </div>
    );
  }

  const elapsed = active ? now - active.startedAt : 0;
  const joining = !!active && phase === "selection" && !active.purchaseOpen;
  const selectionLength = active ? Math.max(1, active.selectionEndsAt - active.startedAt) : SELECTION_MS;
  const waitingLength = active ? Math.max(1, active.drawAt - active.selectionEndsAt) : WAIT_MS;
  const resultLength = active ? Math.max(1, active.endsAt - active.drawAt) : RESULT_MS;
  const segments = [
    { key: "selection", label: "Seçim", start: 0, length: selectionLength },
    { key: "waiting", label: "Bekleme", start: selectionLength, length: waitingLength },
    { key: "result", label: "Sonuç", start: selectionLength + waitingLength, length: resultLength },
  ] as const;

  return (
    // Side by side on phones so that the board stays near the top; stacked on wider screens.
    <div className="flex w-full items-center gap-4 md:block md:w-[300px]" role="timer" aria-label={`${label} ${seconds ?? ""}`}>
      <div className="shrink-0">
        <div className="eyebrow">{label}</div>
        <div className={`flex items-baseline gap-1.5 md:gap-2 ${color}`}>
          <span className="text-[64px] leading-none font-black tabular-nums md:text-[84px]">{seconds ?? "—"}</span>
          {seconds !== null && <span className="text-lg font-bold">sn</span>}
        </div>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex gap-1 md:mt-2" aria-hidden>
          {segments.map((segment) => {
            const fill = joining ? 0 : Math.min(1, Math.max(0, (elapsed - segment.start) / segment.length));
            const isCurrent = active && phase === segment.key;
            return (
              <div
                key={segment.key}
                style={{ flexGrow: segment.key === "selection" ? 6 : 2, flexBasis: 0 }}
              >
                <div className="h-1.5 overflow-hidden rounded-full bg-line/50">
                  <div
                    className={`h-full transition-[width] duration-200 ease-linear ${segment.key === "result" ? "bg-alert" : "bg-gold"}`}
                    style={{ width: `${fill * 100}%` }}
                  />
                </div>
                <div className={`mt-1 hidden text-[10px] font-bold uppercase md:block ${isCurrent ? "text-gold" : "text-ink/45"}`}>
                  {segment.label} {Math.round(segment.length / 1000)}
                </div>
              </div>
            );
          })}
        </div>
        <p className="mt-2 text-sm font-semibold text-ink/80" aria-live="polite">
          {hint}
        </p>
      </div>
    </div>
  );
}
