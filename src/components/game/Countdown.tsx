"use client";

import { Timer } from "lucide-react";
import { phaseAt, PHASE_LABELS } from "@/lib/constants";
import type { RoundView } from "@/lib/types";
import { useServerClock } from "./useGameState";

type Props = {
  round: RoundView | null;
  running: boolean;
  serverNow: () => number;
  compact?: boolean;
  /** "hero" keeps the prop for call-site compatibility; both variants render the stage countdown. */
  variant?: "default" | "hero";
};

function clockText(seconds: number) {
  const safe = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const rest = safe % 60;
  return [hours, minutes, rest].map((part) => String(part).padStart(2, "0")).join(":");
}

export function Countdown({ round, running, serverNow, compact = false }: Props) {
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
      <div className="wt-cd-compact" role="timer" aria-label={`${label} ${seconds ?? ""}`} title={hint}>
        <span>{label}</span>
        <strong className={color}>{seconds ?? "—"}</strong>
      </div>
    );
  }

  return (
    <div
      className="countdown"
      role="timer"
      aria-label={`${label} ${seconds ?? ""}`}
      title={hint}
    >
      <Timer size={30} aria-hidden />
      <div>
        <span>{seconds !== null ? `Kalan Süre · ${label}` : "Durum"}</span>
        <strong className={`${seconds === null ? "is-static" : ""} ${color}`} aria-live="off">
          {seconds !== null ? clockText(seconds) : label}
        </strong>
      </div>
    </div>
  );
}
