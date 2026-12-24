"use client";

import { Coins, Grid3x3, Megaphone, Swords, Ticket, UserRound, Users, Volume2, VolumeX } from "lucide-react";
import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Spinner } from "@/components/ui";
import { phaseAt } from "@/lib/constants";
import { formatNumber } from "@/lib/format";
import { consolationPayouts, consolationSpeech, consolationTotalFor } from "@/lib/payouts";
import type { LastCancelled, RoundView, SessionUser } from "@/lib/types";
import { InfoTicker } from "./InfoTicker";

type Tone = "join" | "open" | "rival" | "warn" | "info" | "result" | "win";
type Notice = { id: number; tag: string; tone: Tone; text: string };
type Ambient = { tag: string; tone: Tone; text: string };

const VOICE_KEY = "wt_croupier_voice";

type NativeTts = { speak: (text: string) => void; stop: () => void };

/** Android WebView kabuğundaki yerel TextToSpeech köprüsü (tarayıcıda bulunmaz). */
function getNativeTts(): NativeTts | null {
  if (typeof window === "undefined") return null;
  const candidate = (window as unknown as { AndroidTts?: Partial<NativeTts> }).AndroidTts;
  return candidate && typeof candidate.speak === "function" && typeof candidate.stop === "function"
    ? (candidate as NativeTts)
    : null;
}

const TONE_TAG: Record<Tone, string> = {
  join: "border-gold/60 bg-gold/10 text-gold",
  open: "border-gold bg-gold text-black",
  rival: "border-[#ff847c]/60 bg-alert/20 text-[#ffb3ae]",
  warn: "border-alert/70 bg-alert/15 text-[#ffb3ae]",
  info: "border-line bg-black text-ink",
  result: "border-alert bg-alert text-white",
  win: "border-gold bg-gold text-black",
};

/** Known Turkish voice names; the croupier must sound female, so female voices win. */
const FEMALE_HINTS = ["emel", "yelda", "filiz", "aslı", "asli", "ayşe", "ayse", "female", "kadın", "kadin"];
const MALE_HINTS = ["tolga", "ahmet", "mehmet", "erkek"];

/**
 * Picks the best Turkish voice, preferring female ones (Microsoft Emel, Yelda, Google Türkçe…)
 * and demoting male voices (Microsoft Tolga). Also tells the caller whether the chosen voice is
 * female, male or unknown so the pitch can be adjusted accordingly.
 */
function pickTurkishVoice(voices: SpeechSynthesisVoice[]) {
  const turkish = voices.filter((voice) => (voice.lang || "").replace("_", "-").toLowerCase().startsWith("tr"));
  const score = (voice: SpeechSynthesisVoice) => {
    const name = voice.name.toLowerCase();
    let value = 0;
    if (FEMALE_HINTS.some((hint) => name.includes(hint))) value += 10;
    if (MALE_HINTS.some((hint) => name.includes(hint))) value -= 20;
    if (name.includes("google")) value += 3;
    return value;
  };
  const ranked = [...turkish].sort((a, b) => score(b) - score(a));
  const voice = ranked[0] ?? null;
  const name = voice?.name.toLowerCase() ?? "";
  return {
    voice,
    female: voice !== null && score(voice) > 0,
    male: voice !== null && MALE_HINTS.some((hint) => name.includes(hint)),
  };
}

type Props = {
  /** True once the first state snapshot has arrived. */
  ready: boolean;
  round: RoundView | null;
  now: number;
  owners: ReadonlyMap<number, string>;
  myName: string | null;
  myCellCount: number;
  prize: number;
  price: number;
  participants: number;
  minParticipants: number;
  running: boolean;
  maintenance: { active: boolean; message: string };
  lastCancelled: LastCancelled | null;
  user: SessionUser | null;
  joinBusy: boolean;
  selectionOpen: boolean;
  canSelect: boolean;
  /** Site-wide sound switch from Back Office > Ayarlar; when false the assistant stays silent. */
  voiceAllowed: boolean;
  rules: string[];
  infoUrl: string;
  onJoin: () => void;
  onOpenBoard: () => void;
  onFocusBoard: () => void;
};

type Tracker = {
  seeded: boolean;
  roundId: number | null;
  purchaseOpen: boolean;
  participants: number;
  cancelledAt: number;
  drawnRound: number;
  waitingKey: string;
  tenSecondKey: string;
};

/**
 * Live talking croupier assistant. Announces every round event (join phase, purchases opened,
 * rival purchase moves, last seconds, draw result, cancellation) with typed-out speech, moving
 * mouth frames, optional Turkish text-to-speech and clickable notification tags. Everything is
 * derived from the existing /api/state feed; no extra table or endpoint is needed.
 */
export function CroupierAssistant({
  ready,
  round,
  now,
  owners,
  myName,
  myCellCount,
  prize,
  price,
  participants,
  minParticipants,
  running,
  maintenance,
  lastCancelled,
  user,
  joinBusy,
  selectionOpen,
  canSelect,
  voiceAllowed,
  rules,
  infoUrl,
  onJoin,
  onOpenBoard,
  onFocusBoard,
}: Props) {
  const [queue, setQueue] = useState<Notice[]>([]);
  const [active, setActive] = useState<Notice | null>(null);
  const [typedCount, setTypedCount] = useState(0);
  const [mouthOpen, setMouthOpen] = useState(false);
  const [voiceOn, setVoiceOn] = useState(true);
  const [voiceSpeaking, setVoiceSpeaking] = useState(false);
  const [voiceVersion, setVoiceVersion] = useState(0);
  const [showRivals, setShowRivals] = useState(false);
  const noticeId = useRef(0);
  const voicesRef = useRef<SpeechSynthesisVoice[]>([]);
  const tracker = useRef<Tracker>({
    seeded: false,
    roundId: null,
    purchaseOpen: false,
    participants: 0,
    cancelledAt: 0,
    drawnRound: 0,
    waitingKey: "",
    tenSecondKey: "",
  });
  const previousOwners = useRef<{ roundId: number | null; map: ReadonlyMap<number, string> } | null>(null);

  const enqueue = useCallback((tag: string, tone: Tone, text: string) => {
    setQueue((current) => {
      if (current.length && current[current.length - 1].text === text) return current;
      const notice: Notice = { id: ++noticeId.current, tag, tone, text };
      const next = [...current, notice];
      return next.length > 4 ? next.slice(next.length - 4) : next;
    });
  }, []);

  // Pump queued announcements one at a time.
  useEffect(() => {
    if (active || queue.length === 0) return;
    const [head, ...rest] = queue;
    setQueue(rest);
    setTypedCount(0);
    setActive(head);
  }, [active, queue]);

  // Typewriter effect while a notice is spoken.
  useEffect(() => {
    if (!active) return;
    const total = active.text.length;
    if (typedCount >= total) return;
    const timeout = window.setTimeout(() => setTypedCount((count) => Math.min(total, count + 2)), 32);
    return () => window.clearTimeout(timeout);
  }, [active, typedCount]);

  // Each notice stays on screen long enough to be read.
  useEffect(() => {
    if (!active) return;
    const duration = Math.min(12_000, Math.max(5_500, 3_000 + active.text.length * 55));
    const timeout = window.setTimeout(() => setActive(null), duration);
    return () => window.clearTimeout(timeout);
  }, [active]);

  const typing = !!active && typedCount < active.text.length;
  const talking = typing || voiceSpeaking;
  const audible = voiceOn && voiceAllowed;

  // Mouth frames alternate while the croupier "speaks".
  useEffect(() => {
    if (!talking) {
      setMouthOpen(false);
      return;
    }
    const interval = window.setInterval(() => setMouthOpen((open) => !open), 115);
    return () => window.clearInterval(interval);
  }, [talking]);

  // Restore the sound preference.
  useEffect(() => {
    try {
      if (window.localStorage.getItem(VOICE_KEY) === "0") setVoiceOn(false);
    } catch {
      // Storage unavailable: keep the default (sound on).
    }
  }, []);

  // Keep the browser voice list fresh (Chrome loads it asynchronously).
  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const synth = window.speechSynthesis;
    const load = () => {
      const list = synth.getVoices();
      if (list.length > 0 && list.length !== voicesRef.current.length) {
        voicesRef.current = list;
        setVoiceVersion((version) => version + 1);
      }
    };
    load();
    synth.addEventListener?.("voiceschanged", load);
    return () => synth.removeEventListener?.("voiceschanged", load);
  }, []);

  // Turkish speech synthesis for the active notice (when sound is enabled).
  useEffect(() => {
    if (!active || !audible) return;

    const nativeTts = getNativeTts();
    if (nativeTts) {
      let cancelled = false;
      let endTimer = 0;
      const speech = active.text.replace(/#/g, "").replace(/["“”]/g, "");
      const startTimer = window.setTimeout(() => {
        if (cancelled) return;
        try {
          nativeTts.stop();
          nativeTts.speak(speech);
          setVoiceSpeaking(true);
          endTimer = window.setTimeout(
            () => {
              if (!cancelled) setVoiceSpeaking(false);
            },
            Math.max(1800, Math.min(12_000, speech.length * 65)),
          );
        } catch {
          setVoiceSpeaking(false);
        }
      }, 50);
      return () => {
        cancelled = true;
        window.clearTimeout(startTimer);
        window.clearTimeout(endTimer);
        try {
          nativeTts.stop();
        } catch {
          // Ignore native stop errors on unmount.
        }
        setVoiceSpeaking(false);
      };
    }

    if (!("speechSynthesis" in window)) return;
    let cancelled = false;
    let timer = 0;
    const synth = window.speechSynthesis;

    const speak = () => {
      if (cancelled) return;
      try {
        synth.cancel();
        const voices = voicesRef.current.length ? voicesRef.current : synth.getVoices();
        const { voice, female, male } = pickTurkishVoice(voices);
        const speech = active.text.replace(/#/g, "").replace(/["“”]/g, "");
        const utterance = new SpeechSynthesisUtterance(speech);
        utterance.lang = "tr-TR";
        // A device that only ships a male Turkish voice (e.g. Microsoft Tolga) still has to
        // sound like the croupier: lift the pitch and keep the pace lively.
        utterance.pitch = female ? 1.12 : male ? 1.72 : 1.2;
        utterance.rate = 1.04;
        if (voice) utterance.voice = voice;
        utterance.onstart = () => {
          if (!cancelled) setVoiceSpeaking(true);
        };
        utterance.onend = () => {
          if (!cancelled) setVoiceSpeaking(false);
        };
        utterance.onerror = () => {
          if (!cancelled) setVoiceSpeaking(false);
        };
        synth.speak(utterance);
      } catch {
        setVoiceSpeaking(false);
      }
    };

    if (voicesRef.current.length === 0 && synth.getVoices().length === 0) {
      // Give the browser a moment to publish its voice list before speaking.
      timer = window.setTimeout(speak, 350);
    } else {
      speak();
    }

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      try {
        synth.cancel();
      } catch {
        // Ignore cancellation errors on unmount.
      }
      setVoiceSpeaking(false);
    };
  }, [active, audible, voiceVersion]);

  function toggleVoice() {
    const next = !voiceOn;
    setVoiceOn(next);
    try {
      window.localStorage.setItem(VOICE_KEY, next ? "1" : "0");
    } catch {
      // Preference is only remembered when storage is available.
    }
    if (!next) {
      try {
        getNativeTts()?.stop();
      } catch {
        // Ignore native stop errors.
      }
      try {
        if ("speechSynthesis" in window) window.speechSynthesis.cancel();
      } catch {
        // Ignore cancellation errors.
      }
      setVoiceSpeaking(false);
    }
  }

  // Round lifecycle announcements: new round, joins, purchases opened, last seconds, draw, cancel.
  useEffect(() => {
    if (!ready) return;
    const t = tracker.current;
    const roundId = round?.id ?? null;
    const purchaseOpenNow = round?.purchaseOpen ?? false;
    const extraJoinLeft =
      round && !purchaseOpenNow && round.extraJoinEndsAt
        ? Math.max(0, Math.ceil((round.extraJoinEndsAt - now) / 1000))
        : null;

    if (!t.seeded) {
      t.seeded = true;
      t.roundId = roundId;
      t.purchaseOpen = purchaseOpenNow;
      t.participants = participants;
      t.cancelledAt = lastCancelled?.at ?? 0;
      t.drawnRound = round?.status === "drawn" ? round.id : 0;
      if (round?.status === "open") {
        const remaining = Math.max(0, round.minParticipants - participants);
        enqueue(
          "HOŞ GELDİN",
          "join",
          purchaseOpenNow
            ? `Hoş geldin! El #${round.id} başladı, satın alma açık. Karelerini tıklayarak veya rastgele seçerek alabilirsin!`
            : extraJoinLeft !== null && extraJoinLeft > 0
              ? `Hoş geldin! El #${round.id} için ek katılım süresi işliyor: ${extraJoinLeft} sn. Yeni oyuncular hâlâ katılabilir; süre bitince kare seçimi açılır.`
              : `Hoş geldin! El #${round.id} için katılım açık. "Oyuna Katıl" butonuna bas; en az ${round.minParticipants} katılımcıya ulaşılınca ek katılım süresi başlar, süre bitince kare seçimi açılır.${remaining > 0 ? ` ${remaining} katılımcı daha gerekli.` : ""}`,
        );
      }
      return;
    }

    const cancelledAt = lastCancelled?.at ?? 0;
    if (cancelledAt && cancelledAt !== t.cancelledAt && lastCancelled) {
      t.cancelledAt = cancelledAt;
      enqueue(
        "İPTAL",
        "warn",
        `El #${lastCancelled.roundId} iptal edildi. Yeni el birazdan başlıyor!`,
      );
    }

    if (roundId !== t.roundId) {
      t.roundId = roundId;
      t.purchaseOpen = purchaseOpenNow;
      t.participants = participants;
      t.drawnRound = 0;
      t.waitingKey = "";
      t.tenSecondKey = "";
      if (round?.status === "open") {
        enqueue(
          "YENİ EL",
          "join",
          purchaseOpenNow
            ? `El #${round.id} başladı! Satın alma açık, karelerini seçmeye başlayabilirsin. Daha çok kutu seç, şansını katla!`
            : `El #${round.id} başladı! "Oyuna Katıl" butonuna bas; en az ${round.minParticipants} katılımcıya ulaşılınca ek katılım süresi başlar, süre bitince kare seçimi açılır.`,
        );
      }
    } else if (round) {
      if (purchaseOpenNow && !t.purchaseOpen) {
        t.purchaseOpen = true;
        t.participants = participants;
        const openingText = `Katılımcı sayısı kesinleşti (${participants} kişi)! Kare seçimi açıldı; karelerini tıklayarak veya rastgele seçerek alabilirsin. Toplam dağıtılacak ikramiye ${formatNumber(round.prize)} kredi — daha çok kutu seç, şansını katla!`;
        enqueue("SATIN ALMA AÇILDI", "open", openingText);
      } else if (participants > t.participants) {
        t.participants = participants;
        if (round.status === "open") {
          const remaining = Math.max(0, round.minParticipants - participants);
          enqueue(
            "KATILIM",
            "join",
            remaining > 0
              ? `Çekilişe katılan katılımcı ${participants} kişi oldu! Katılım için ${remaining} katılımcı daha gerekli.`
              : purchaseOpenNow
                ? `Çekilişe katılan katılımcı ${participants} kişi oldu! Satın alma açık, karelerini seçebilirsin.`
                : extraJoinLeft !== null && extraJoinLeft > 0
                  ? `Çekilişe katılan katılımcı ${participants} kişi oldu! Ek katılım süresi başladı: ${extraJoinLeft} sn. Yeni oyuncular hâlâ katılabilir; süre bitince kare seçimi açılacak.`
                  : `Çekilişe katılan katılımcı ${participants} kişi oldu! Ek katılım süresi doldu, kare seçimi açılıyor…`,
          );
        }
      } else if (participants < t.participants) {
        t.participants = participants;
      }
      if (!purchaseOpenNow) t.purchaseOpen = false;

      if (round.status === "open") {
        const phase = phaseAt(now, round);
        const windowKey = `${round.id}:${round.selectionEndsAt}`;
        if (phase === "waiting" && t.waitingKey !== windowKey) {
          t.waitingKey = windowKey;
          enqueue("ÇEKİLİŞ HAZIRLIĞI", "info", "Süre doldu! Satış kapandı, çekiliş hazırlanıyor. Gözlerini tabloya çevir!");
        }
        if (phase === "selection" && round.purchaseOpen) {
          // Only a running selection window has a countdown; the joining phase is open-ended.
          const left = round.selectionEndsAt - now;
          if (left > 0 && left <= 10_000 && t.tenSecondKey !== windowKey) {
            t.tenSecondKey = windowKey;
            enqueue("SON 10 SANİYE", "warn", "Son 10 saniye! Karelerini seçmeyi unutma, şansını katla!");
          }
        }
      }

      if (round.status === "drawn" && t.drawnRound !== round.id) {
        t.drawnRound = round.id;
        const cell = round.winningCell ?? 0;
        const outcome = round.outcome ?? (round.winner ? "winner" : "no_winner");
        if (outcome === "winner" && round.winner) {
          const mine = myName !== null && round.winner === myName;
          enqueue(
            mine ? "KAZANDIN" : "KAZANAN",
            mine ? "win" : "result",
            mine
              ? `Tebrikler ${round.winner}! Çıkan kare ${cell}. ${formatNumber(round.prize)} kredi kazandın!`
              : `Çekiliş yapıldı! Çıkan kare ${cell}. Tam isabet! Kazanan ${round.winner}, ${formatNumber(round.prize)} kredi kazandı! Tebrikler!`,
          );
        } else if (outcome === "consolation") {
          const payouts = round.payouts ?? [];
          const summary = consolationSpeech(payouts);
          const mine = consolationTotalFor(payouts, myName);
          enqueue(
            mine > 0 ? "TESELLİ KAZANDIN" : "TESELLİ",
            mine > 0 ? "win" : "result",
            `Çekiliş yapıldı! Çıkan kare ${cell}. Tam isabet çıkmadı!${
              consolationPayouts(payouts).length ? ` Teselli ikramiyesi dağılımı: ${summary}.` : ""
            }${
              mine > 0
                ? ` Tebrikler ${myName}, toplam ${formatNumber(mine)} kredi teselli ikramiyesi kazandın!`
                : ""
            }`,
          );
        } else {
          enqueue(
            "SONUÇ",
            "result",
            `Çekiliş yapıldı! Çıkan kare ${cell}. Tam isabet çıkmadı, kazanan yok. Şansını bir sonraki elde dene!`,
          );
        }
      }
    }
  }, [ready, round, now, participants, lastCancelled, myName, enqueue]);

  // Rival purchase moves: announced as new squares owned by other players arrive.
  useEffect(() => {
    if (!ready) return;
    const roundId = round?.id ?? null;
    const previous = previousOwners.current;
    if (!previous) {
      previousOwners.current = { roundId, map: owners };
      return;
    }
    if (previous.roundId !== roundId) {
      previousOwners.current = { roundId, map: owners };
      return;
    }
    if (previous.map === owners) return;
    previousOwners.current = { roundId, map: owners };

    // Only announce real additions (a strict superset); resets are silent.
    for (const [cell, name] of previous.map) {
      if (owners.get(cell) !== name) return;
    }
    const additions = new Map<string, number>();
    let addedRivals = 0;
    for (const [cell, name] of owners) {
      if (previous.map.has(cell)) continue;
      if (myName !== null && name === myName) continue;
      additions.set(name, (additions.get(name) ?? 0) + 1);
      addedRivals++;
    }
    if (!addedRivals) return;

    let totalRivals = 0;
    for (const name of owners.values()) {
      if (myName === null || name !== myName) totalRivals++;
    }
    const buyers = [...additions.entries()].sort((a, b) => b[1] - a[1]);
    const top = buyers[0];
    if (buyers.length === 1 && top) {
      enqueue(
        "RAKİP HAMLESİ",
        "rival",
        `${top[0]} ${top[1]} kare aldı! Rakip satın alma hamlesi toplam ${totalRivals} kare. Sen de daha çok kutu seç, şansını katla!`,
      );
    } else {
      enqueue(
        "RAKİP HAMLESİ",
        "rival",
        `Rakipler ${addedRivals} yeni kare aldı! Rakip satın alma hamlesi toplam ${totalRivals} kare. Sen de daha çok kutu seç, şansını katla!`,
      );
    }
  }, [owners, ready, round, myName, enqueue]);

  const { rivalCells, rivals } = useMemo(() => {
    const counts = new Map<string, number>();
    let total = 0;
    for (const name of owners.values()) {
      if (myName !== null && name === myName) continue;
      total++;
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return { rivalCells: total, rivals: [...counts.entries()].sort((a, b) => b[1] - a[1]) };
  }, [owners, myName]);

  const ambient = useMemo<Ambient>(() => {
    if (!ready) {
      return { tag: "HAZIRLANIYOR", tone: "info", text: "Oyun bilgileri yükleniyor…" };
    }
    if (maintenance.active) {
      return {
        tag: "BAKIM",
        tone: "warn",
        text: maintenance.message || "Sistem bakım çalışmasında. Kısa süre sonra tekrar deneyin.",
      };
    }
    if (!running) {
      return {
        tag: "DURDURULDU",
        tone: "info",
        text: "Turlar yönetici tarafından durduruldu. Devam eden el tamamlandıktan sonra yeni el açılmaz.",
      };
    }
    if (!round) {
      return { tag: "BEKLEME", tone: "info", text: "Yeni el hazırlanıyor. Birazdan katılım başlayacak!" };
    }
    if (round.status === "cancelled") {
      return {
        tag: "İPTAL",
        tone: "warn",
        text: "El iptal edildi. Yeni el birazdan başlıyor!",
      };
    }
    if (round.status === "drawn") {
      const cell = round.winningCell ?? 0;
      const outcome = round.outcome ?? (round.winner ? "winner" : "no_winner");
      if (outcome === "consolation") {
        return {
          tag: "TESELLİ",
          tone: "info",
          text: `El #${round.id} sonucu: çıkan kare ${cell}, tam isabet çıkmadı. Teselli ikramiyesi dağılımı: ${consolationSpeech(round.payouts ?? [])}. Yeni el hazırlanıyor…`,
        };
      }
      return {
        tag: "SONUÇ",
        tone: "info",
        text:
          outcome === "winner" && round.winner
            ? `El #${round.id} sonucu: çıkan kare ${cell}, kazanan ${round.winner} (${formatNumber(round.prize)} kredi). Yeni el hazırlanıyor…`
            : `El #${round.id} sonucu: çıkan kare ${cell}, tam isabet çıkmadı, kazanan yok. Yeni el hazırlanıyor…`,
      };
    }
    const phase = phaseAt(now, round);
    const remaining = Math.max(0, round.minParticipants - participants);
    if (!round.purchaseOpen) {
      if (remaining > 0) {
        return {
          tag: "KATILIM",
          tone: "join",
          text: `Katılım açık! Çekilişe katılan katılımcı ${participants} kişi. Katılımın tamamlanması için ${remaining} katılımcı daha gerekli. "Oyuna Katıl" butonuna bas!`,
        };
      }
      const extraLeft = round.extraJoinEndsAt ? Math.max(0, Math.ceil((round.extraJoinEndsAt - now) / 1000)) : null;
      if (extraLeft !== null && extraLeft > 0) {
        return {
          tag: "EK KATILIM",
          tone: "open",
          text: `Katılımcı şartı sağlandı! Ek katılım süresi: ${extraLeft} sn. Yeni oyuncular hâlâ katılabilir; süre bitince kare seçimi açılacak.`,
        };
      }
      return {
        tag: "SEÇİM AÇILIYOR",
        tone: "open",
        text: "Ek katılım süresi doldu! Kare seçimi açılıyor; karelerini tıklayarak veya rastgele seçerek alabilirsin.",
      };
    }
    if (phase === "waiting") {
      return { tag: "ÇEKİLİŞ", tone: "info", text: "Satış kapandı, çekiliş bekleniyor. Heyecan dorukta!" };
    }
    return {
      tag: "SATIN ALMA AÇIK",
      tone: "open",
      text: `Satın alma açık! Rakip satın alma hamlesi: ${rivalCells} kare. Toplam ikramiye ${formatNumber(round.prize)} kredi — daha çok kutu seç, şansını katla!`,
    };
  }, [ready, maintenance, running, round, now, participants, rivalCells]);

  function announceParticipants() {
    const remaining = Math.max(0, minParticipants - participants);
    enqueue(
      "KATILIM",
      "join",
      !ready || !round
        ? "Şu an açık bir el yok. Yeni el başladığında katılımcı sayısı burada görünecek."
        : remaining > 0
          ? `Çekilişe katılan katılımcı ${participants} kişi oldu! Katılımın tamamlanması için ${remaining} katılımcı daha gerekli.`
          : round.purchaseOpen
            ? `Çekilişe katılan katılımcı ${participants} kişi oldu! Satın alma açık, karelerini seçebilirsin!`
            : `Çekilişe katılan katılımcı ${participants} kişi oldu! Katılımcı şartı sağlandı, ek katılım süresi işliyor, ardından kare seçimi açılacak.`,
    );
  }

  function toggleRivals() {
    setShowRivals((open) => !open);
    const top = rivals[0];
    enqueue(
      "RAKİP HAMLESİ",
      "rival",
      rivalCells === 0
        ? "Henüz rakip satın alma hamlesi yok. İlk kareyi sen al, şansını katla!"
        : `Rakiplerin satın alma hamlesi toplam ${rivalCells} kare.${top ? ` En hareketli rakip ${top[0]}: ${top[1]} kare.` : ""} Sen de daha çok kutu seç, şansını katla!`,
    );
  }

  function announcePrize() {
    enqueue(
      "İKRAMİYE",
      "open",
      `Toplam dağıtılacak ikramiye ${formatNumber(prize)} kredi! Daha çok kutu seç, şansını katla!`,
    );
  }

  function announceMine() {
    enqueue(
      "KARELERİM",
      "info",
      myCellCount > 0
        ? `Bu elde ${myCellCount} karen var (${formatNumber(myCellCount * price)} kredi). Daha çok kutu seç, şansını katla!`
        : "Bu elde henüz karen yok. Daha çok kutu seç, şansını katla!",
    );
  }

  const displayTone = active ? active.tone : ambient.tone;
  const displayTag = active ? active.tag : ambient.tag;

  return (
    <section aria-label="Kurpiyer asistan bilgilendirme" className="croupier-card panel mb-4 p-3 sm:p-4">
      <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-center sm:gap-4">
        <div className={`croupier-avatar shrink-0 ${talking ? "is-talking" : ""}`}>
          <span className="croupier-ring" aria-hidden />
          <span className="croupier-frame">
            <Image
              src="/croupier.jpg"
              alt="Kurpiyer bayan asistan"
              fill
              sizes="140px"
              className={mouthOpen ? "opacity-0" : "opacity-100"}
            />
            <Image
              src="/croupier-talk.jpg"
              alt=""
              aria-hidden
              fill
              sizes="140px"
              className={mouthOpen ? "opacity-100" : "opacity-0"}
            />
          </span>
          <span className="croupier-live">
            <span className="croupier-live-dot" aria-hidden /> CANLI
          </span>
        </div>

        <div className="w-full min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <Megaphone size={14} className="shrink-0 text-gold" aria-hidden />
            <span className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-gold">
              Bilgilendirme · Kurpiyer Asistan
            </span>
            <span className="croupier-waves ml-1" data-on={talking || undefined} aria-hidden>
              <i />
              <i />
              <i />
              <i />
            </span>
            <button
              type="button"
              onClick={toggleVoice}
              disabled={!voiceAllowed}
              aria-pressed={audible}
              title={
                !voiceAllowed
                  ? "Kurpiyer sesi yönetici tarafından kapatıldı"
                  : audible
                    ? "Sesli anlatımı kapat"
                    : "Sesli anlatımı aç"
              }
              aria-label={
                !voiceAllowed
                  ? "Kurpiyer sesi yönetici tarafından kapatıldı"
                  : audible
                    ? "Sesli anlatımı kapat"
                    : "Sesli anlatımı aç"
              }
              className="ml-auto inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line text-ink/80 transition-colors hover:border-gold hover:text-gold disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:border-line disabled:hover:text-ink/80"
            >
              {audible ? <Volume2 size={14} aria-hidden /> : <VolumeX size={14} aria-hidden />}
            </button>
          </div>

          <div className="mt-2 rounded-md border border-line/60 bg-black/55 px-2.5 py-1.5">
            <InfoTicker rules={rules} infoUrl={infoUrl} />
          </div>

          <div className="mt-2 flex flex-wrap items-start gap-2">
            <span className={`croupier-tag mt-0.5 border ${TONE_TAG[displayTone]}`}>{displayTag}</span>
            <div className="min-w-0 flex-1 basis-52">
              <p key={active ? `n${active.id}` : `a${ambient.tag}`} className={`croupier-bubble ${active ? "animate-pop" : ""}`}>
                {active ? active.text.slice(0, typedCount) : ambient.text}
                {active && typing && (
                  <span className="croupier-caret" aria-hidden>
                    ▌
                  </span>
                )}
              </p>
              <span className="sr-only" role="status" aria-live="polite">
                {active ? active.text : ""}
              </span>
            </div>
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              className="croupier-chip"
              onClick={announceParticipants}
              title="Katılımcı durumunu bildir"
            >
              <Users size={13} aria-hidden />{" "}
              <span className="tabular-nums">
                {participants}/{minParticipants}
              </span>{" "}
              Katılımcı
            </button>
            <button
              type="button"
              className="croupier-chip"
              aria-pressed={showRivals}
              onClick={toggleRivals}
              title="Rakip satın alma hamlelerini göster"
            >
              <Swords size={13} aria-hidden /> Rakip Hamlesi:{" "}
              <strong className="tabular-nums text-gold">{rivalCells}</strong>
            </button>
            <button type="button" className="croupier-chip" onClick={announcePrize} title="İkramiye bilgisini bildir">
              <Coins size={13} aria-hidden /> İkramiye:{" "}
              <strong className="tabular-nums text-gold">{formatNumber(prize)}</strong>
            </button>
            {user?.role === "member" && (
              <button type="button" className="croupier-chip" onClick={announceMine} title="Karelerin hakkında bilgi">
                <Ticket size={13} aria-hidden /> Karelerim:{" "}
                <strong className="tabular-nums text-gold">{myCellCount}</strong>
              </button>
            )}
            {canSelect && (
              <button type="button" className="croupier-chip is-active" onClick={onFocusBoard} title="Oyun tablosuna git">
                <Grid3x3 size={13} aria-hidden /> Kare Seç
              </button>
            )}
            {round?.status === "open" && selectionOpen && !round.purchaseOpen && !round.joined && user?.role !== "admin" && (
              <button type="button" className="btn btn-gold btn-sm" onClick={onJoin} disabled={joinBusy}>
                {joinBusy ? <Spinner size={13} /> : <UserRound size={13} aria-hidden />} Oyuna Katıl
              </button>
            )}
            {round && (
              <button type="button" className="croupier-chip" onClick={onOpenBoard} title="Tüm tabloyu aç">
                <Grid3x3 size={13} aria-hidden /> Tüm Tablo
              </button>
            )}
          </div>

          {showRivals && (
            <div className="mt-2 animate-pop rounded-md border border-line/70 bg-black px-2.5 py-2 text-xs text-ink/80">
              {rivals.length ? (
                <>
                  <div className="font-extrabold text-gold">
                    Rakip satın alma hamleleri · toplam {rivalCells} kare
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {rivals.slice(0, 8).map(([name, count]) => (
                      <span key={name} className="rounded-full border border-line bg-panel px-2 py-0.5 font-bold">
                        {name} <span className="tabular-nums text-gold">{count}</span>
                      </span>
                    ))}
                    {rivals.length > 8 && (
                      <span className="px-1 py-0.5 text-ink/55">+{rivals.length - 8} rakip daha</span>
                    )}
                  </div>
                </>
              ) : (
                <div className="font-semibold text-ink/70">
                  Henüz rakip satın alma hamlesi yok. İlk kareyi sen al, şansını katla!
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
