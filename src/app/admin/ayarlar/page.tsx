"use client";

import { ArrowDown, ArrowUp, Banknote, Coins, ExternalLink, Eye, EyeOff, Grid3x3, Megaphone, Play, Plus, Save, Square, Trash2, Volume2, VolumeX, Wrench } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { PageHeader, useApi } from "@/components/admin/common";
import { useToast } from "@/components/providers";
import { Badge, ConfirmDialog, ErrorNote, Loading, Spinner } from "@/components/ui";
import { api } from "@/lib/client";
import {
  BOX_NUMBERING_METHODS,
  CELL_PRICE,
  LIMITS,
  PHASE_LABELS,
  TIE_BREAK_METHODS,
  WINNER_SHARE_METHODS,
  WITHDRAW_MODES,
  WITHDRAW_MODE_DESCRIPTIONS,
  type BoxNumberingMethod,
  type TieBreakMethod,
  type WinnerShareMethod,
  type WithdrawMode,
} from "@/lib/constants";
import { autoQuota, capacityFor, computeConsolation, computeDistribution } from "@/lib/distribution";
import { formatDateTime, formatNumber } from "@/lib/format";
import type { InfoRuleRow, SettingsData } from "@/lib/types";

type GameDraft = {
  cellPrice: string;
  selectionSec: string;
  waitSec: string;
  resultSec: string;
  minParticipants: string;
  extraJoinSec: string;
};

type CapacityDraft = {
  base: string;
  per: string;
  max: string;
  totalAuto: string;
  numbering: BoxNumberingMethod;
  freeSelection: boolean;
};

type DistributionDraft = {
  winner: string;
  house: string;
  carry: string;
  noWinnerHouse: string;
  noWinnerCarry: string;
  lucky1: string;
  lucky2: string;
  lucky3: string;
  tieBreak: TieBreakMethod;
  allowMulti: boolean;
  winnerShare: WinnerShareMethod;
};

type RuleDraft = { key: string; id: number | null; text: string; isActive: boolean };

const toRuleDrafts = (rules: InfoRuleRow[]): RuleDraft[] =>
  rules.map((r) => ({ key: `r-${r.id}`, id: r.id, text: r.text, isActive: r.isActive }));

function parseWhole(raw: string): number | null {
  if (raw.trim() === "") return null;
  const value = Number(raw);
  return Number.isInteger(value) ? value : null;
}

function parsePercent(raw: string): number | null {
  const value = parseWhole(raw);
  return value !== null && value >= 0 && value <= 100 ? value : null;
}

export default function SettingsPage() {
  const toast = useToast();
  const { data, error, reload } = useApi<SettingsData>("/api/admin/settings", 3000);
  const [confirming, setConfirming] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [maintBusy, setMaintBusy] = useState(false);
  const [assistantBusy, setAssistantBusy] = useState(false);
  const [withdrawDraft, setWithdrawDraft] = useState<WithdrawMode | null>(null);
  const [withdrawSaving, setWithdrawSaving] = useState(false);

  // Bilgilendirme linki + ödeme notu
  const [infoDraft, setInfoDraft] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState<string | null>(null);
  const [infoSaving, setInfoSaving] = useState(false);

  // Bakım mesajı
  const [maintDraft, setMaintDraft] = useState<string | null>(null);
  const [maintSaving, setMaintSaving] = useState(false);

  // Oyun ayarları
  const [gameDraft, setGameDraft] = useState<GameDraft | null>(null);
  const [gameSaving, setGameSaving] = useState(false);

  // Dinamik kutu kapasitesi
  const [capacityDraft, setCapacityDraft] = useState<CapacityDraft | null>(null);
  const [capacitySaving, setCapacitySaving] = useState(false);

  // Ödül dağıtım algoritması
  const [distributionDraft, setDistributionDraft] = useState<DistributionDraft | null>(null);
  const [distributionSaving, setDistributionSaving] = useState(false);

  // Bilgilendirme kuralları
  const { data: rulesData, error: rulesError, reload: reloadRules } = useApi<{ rules: InfoRuleRow[] }>("/api/admin/info-rules");
  const [rules, setRules] = useState<RuleDraft[] | null>(null);
  const [rulesSaving, setRulesSaving] = useState(false);
  const serverRules = rulesData ? toRuleDrafts(rulesData.rules) : [];
  const ruleList = rules ?? serverRules;

  if (!data) {
    return (
      <>
        <PageHeader title="Ayarlar" description="Oyun, bakım, ödeme ve bilgilendirme ayarları." />
        {error ? (
          <div className="overflow-hidden rounded-lg">
            <ErrorNote message={error} onRetry={reload} />
          </div>
        ) : (
          <Loading />
        )}
      </>
    );
  }

  const infoUrl = infoDraft ?? data.infoUrl;
  const paymentNote = noteDraft ?? data.paymentNote;
  const infoDirty = infoUrl.trim() !== data.infoUrl || paymentNote.trim() !== data.paymentNote;

  const maintMessage = maintDraft ?? data.maintenanceMessage;
  const maintDirty = maintMessage.trim() !== data.maintenanceMessage;

  const game: GameDraft = gameDraft ?? {
    cellPrice: String(data.cellPrice),
    selectionSec: String(Math.round(data.selectionMs / 1000)),
    waitSec: String(Math.round(data.waitMs / 1000)),
    resultSec: String(Math.round(data.resultMs / 1000)),
    minParticipants: String(data.minParticipants),
    extraJoinSec: String(Math.round(data.extraJoinMs / 1000)),
  };
  const gameDirty =
    Number(game.cellPrice) !== data.cellPrice ||
    Number(game.selectionSec) * 1000 !== data.selectionMs ||
    Number(game.waitSec) * 1000 !== data.waitMs ||
    Number(game.resultSec) * 1000 !== data.resultMs ||
    Number(game.minParticipants) !== data.minParticipants ||
    Number(game.extraJoinSec) * 1000 !== data.extraJoinMs;

  const capacity: CapacityDraft = capacityDraft ?? {
    base: String(data.baseParticipantCount),
    per: String(data.boxesPerParticipant),
    max: String(data.maxBoxesPerPlayer),
    totalAuto: String(data.totalAutoBoxes),
    numbering: data.boxNumberingMethod,
    freeSelection: data.allowFreeBoxSelection,
  };
  const capacityDirty =
    Number(capacity.base) !== data.baseParticipantCount ||
    Number(capacity.per) !== data.boxesPerParticipant ||
    Number(capacity.max) !== data.maxBoxesPerPlayer ||
    Number(capacity.totalAuto) !== data.totalAutoBoxes ||
    capacity.numbering !== data.boxNumberingMethod ||
    capacity.freeSelection !== data.allowFreeBoxSelection;
  const capacityBase = parseWhole(capacity.base);
  const capacityPer = parseWhole(capacity.per);
  const capacityMax = parseWhole(capacity.max);
  const capacityTotalAuto = parseWhole(capacity.totalAuto);
  const previewBase =
    capacityBase !== null && capacityBase >= LIMITS.baseParticipantCount.min && capacityBase <= LIMITS.baseParticipantCount.max
      ? capacityBase
      : null;
  const previewPer =
    capacityPer !== null && capacityPer >= LIMITS.boxesPerParticipant.min && capacityPer <= LIMITS.boxesPerParticipant.max
      ? capacityPer
      : null;
  const previewTotalAuto =
    capacityTotalAuto !== null &&
    capacityTotalAuto >= LIMITS.totalAutoBoxes.min &&
    capacityTotalAuto <= LIMITS.totalAutoBoxes.max
      ? capacityTotalAuto
      : null;
  const previewMax = capacityMax !== null && capacityMax >= LIMITS.maxBoxesPerPlayer.min ? capacityMax : null;
  const capacityPreview =
    previewBase !== null && previewPer !== null
      ? [previewBase, previewBase + 1, previewBase + 10, previewBase * 2].map((participants) => ({
          participants,
          capacity: capacityFor(participants, { baseParticipantCount: previewBase, boxesPerParticipant: previewPer }),
          quota:
            previewTotalAuto !== null
              ? autoQuota(participants, {
                  boxesPerParticipant: previewPer,
                  totalAutoBoxes: previewTotalAuto,
                  maxBoxesPerPlayer: previewMax,
                })
              : null,
        }))
      : [];

  const distribution: DistributionDraft = distributionDraft ?? {
    winner: String(data.winnerPercentage),
    house: String(data.housePercentage),
    carry: String(data.carryPercentage),
    noWinnerHouse: String(data.noWinnerHousePercentage),
    noWinnerCarry: String(data.noWinnerCarryPercentage),
    lucky1: String(data.lucky1Percentage),
    lucky2: String(data.lucky2Percentage),
    lucky3: String(data.lucky3Percentage),
    tieBreak: data.tieBreakMethod,
    allowMulti: data.allowMultiPrize,
    winnerShare: data.winnerShareMethod,
  };
  const distributionDirty =
    Number(distribution.winner) !== data.winnerPercentage ||
    Number(distribution.house) !== data.housePercentage ||
    Number(distribution.carry) !== data.carryPercentage ||
    Number(distribution.noWinnerHouse) !== data.noWinnerHousePercentage ||
    Number(distribution.noWinnerCarry) !== data.noWinnerCarryPercentage ||
    Number(distribution.lucky1) !== data.lucky1Percentage ||
    Number(distribution.lucky2) !== data.lucky2Percentage ||
    Number(distribution.lucky3) !== data.lucky3Percentage ||
    distribution.tieBreak !== data.tieBreakMethod ||
    distribution.allowMulti !== data.allowMultiPrize ||
    distribution.winnerShare !== data.winnerShareMethod;
  const winPct = parsePercent(distribution.winner);
  const housePct = parsePercent(distribution.house);
  const carryPct = parsePercent(distribution.carry);
  const noWinHousePct = parsePercent(distribution.noWinnerHouse);
  const noWinCarryPct = parsePercent(distribution.noWinnerCarry);
  const lucky1Pct = parsePercent(distribution.lucky1);
  const lucky2Pct = parsePercent(distribution.lucky2);
  const lucky3Pct = parsePercent(distribution.lucky3);
  const winSum = (winPct ?? 0) + (housePct ?? 0) + (carryPct ?? 0);
  const noWinSum = (noWinHousePct ?? 0) + (noWinCarryPct ?? 0) + (lucky1Pct ?? 0) + (lucky2Pct ?? 0) + (lucky3Pct ?? 0);
  const winValid = winPct !== null && housePct !== null && carryPct !== null && winSum === 100;
  const noWinValid =
    noWinHousePct !== null &&
    noWinCarryPct !== null &&
    lucky1Pct !== null &&
    lucky2Pct !== null &&
    lucky3Pct !== null &&
    noWinSum === 100;
  const distributionValid = winValid && noWinValid;
  const distributionRatios =
    winValid &&
    noWinValid &&
    winPct !== null &&
    housePct !== null &&
    carryPct !== null &&
    noWinHousePct !== null &&
    noWinCarryPct !== null &&
    lucky1Pct !== null &&
    lucky2Pct !== null &&
    lucky3Pct !== null
      ? {
          winnerPercentage: winPct,
          housePercentage: housePct,
          carryPercentage: carryPct,
          noWinnerHousePercentage: noWinHousePct,
          noWinnerCarryPercentage: noWinCarryPct,
          lucky1Percentage: lucky1Pct,
          lucky2Percentage: lucky2Pct,
          lucky3Percentage: lucky3Pct,
          tieBreakMethod: distribution.tieBreak,
          allowMultiPrize: distribution.allowMulti,
          winnerShareMethod: distribution.winnerShare,
        }
      : null;
  const distributionExample = distributionRatios
    ? {
        winner: computeDistribution(1000, 500, true, distributionRatios),
        noWinner: computeConsolation(1000, 500, {
          housePercentage: distributionRatios.noWinnerHousePercentage,
          lucky1Percentage: distributionRatios.lucky1Percentage,
          lucky2Percentage: distributionRatios.lucky2Percentage,
          lucky3Percentage: distributionRatios.lucky3Percentage,
          carryPercentage: distributionRatios.noWinnerCarryPercentage,
        }),
      }
    : null;

  const rulesDirty =
    rules !== null &&
    JSON.stringify(rules.map((r) => ({ id: r.id, text: r.text.trim(), isActive: r.isActive }))) !==
      JSON.stringify(serverRules.map((r) => ({ id: r.id, text: r.text.trim(), isActive: r.isActive })));

  const roundActive = data.round && data.round.phase !== "ended" && data.round.phase !== "cancelled" ? data.round : null;
  const withdrawMode: WithdrawMode = withdrawDraft ?? data.withdrawMode;
  const withdrawDirty = withdrawMode !== data.withdrawMode;

  async function toggleRounds() {
    if (!data) return;
    setSwitching(true);
    try {
      await api("/api/admin/settings", { running: !data.running });
      toast.success(data.running ? "Turlar durduruldu." : "Turlar başlatıldı.");
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSwitching(false);
      setConfirming(false);
    }
  }

  async function toggleMaintenance() {
    if (!data) return;
    setMaintBusy(true);
    try {
      await api("/api/admin/settings", { maintenanceMode: !data.maintenanceMode });
      toast.success(data.maintenanceMode ? "Bakım modu kapatıldı." : "Bakım modu açıldı.");
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setMaintBusy(false);
    }
  }

  async function toggleAssistant(
    patch: { assistantVoice?: boolean; assistantHidden?: boolean },
    message: string,
  ) {
    setAssistantBusy(true);
    try {
      await api("/api/admin/settings", patch);
      toast.success(message);
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setAssistantBusy(false);
    }
  }

  async function saveWithdrawMode(event: FormEvent) {
    event.preventDefault();
    if (!withdrawDirty) return;
    setWithdrawSaving(true);
    try {
      await api("/api/admin/settings", { withdrawMode });
      toast.success("Çekim kapsamı kaydedildi.");
      setWithdrawDraft(null);
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setWithdrawSaving(false);
    }
  }

  async function saveMaintenanceMessage(event: FormEvent) {
    event.preventDefault();
    if (!maintDirty) return;
    setMaintSaving(true);
    try {
      await api("/api/admin/settings", { maintenanceMessage: maintMessage.trim() });
      toast.success("Bakım mesajı kaydedildi.");
      setMaintDraft(null);
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setMaintSaving(false);
    }
  }

  async function saveInfo(event: FormEvent) {
    event.preventDefault();
    if (!data || !infoDirty) return;
    const body: Record<string, string> = {};
    if (infoUrl.trim() !== data.infoUrl) body.infoUrl = infoUrl.trim();
    if (paymentNote.trim() !== data.paymentNote) body.paymentNote = paymentNote.trim();
    setInfoSaving(true);
    try {
      await api("/api/admin/settings", body);
      toast.success("Bilgilendirme ve ödeme ayarları kaydedildi.");
      setInfoDraft(null);
      setNoteDraft(null);
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setInfoSaving(false);
    }
  }

  async function saveGame(event: FormEvent) {
    event.preventDefault();
    if (!data) return;
    const cellPrice = Number(game.cellPrice);
    const selectionSec = Number(game.selectionSec);
    const waitSec = Number(game.waitSec);
    const resultSec = Number(game.resultSec);
    const minParticipants = Number(game.minParticipants);
    const extraJoinSec = Number(game.extraJoinSec);
    const checks: [string, number, { min: number; max: number }][] = [
      ["Kare fiyatı", cellPrice, LIMITS.cellPrice],
      ["Seçim süresi (sn)", selectionSec, { min: LIMITS.selectionMs.min / 1000, max: LIMITS.selectionMs.max / 1000 }],
      ["Bekleme süresi (sn)", waitSec, { min: LIMITS.waitMs.min / 1000, max: LIMITS.waitMs.max / 1000 }],
      ["Sonuç süresi (sn)", resultSec, { min: LIMITS.resultMs.min / 1000, max: LIMITS.resultMs.max / 1000 }],
      ["Minimum katılımcı", minParticipants, LIMITS.minParticipants],
      ["Ek katılım süresi (sn)", extraJoinSec, { min: LIMITS.extraJoinMs.min / 1000, max: LIMITS.extraJoinMs.max / 1000 }],
    ];
    for (const [label, value, limit] of checks) {
      if (!Number.isInteger(value) || value < limit.min || value > limit.max) {
        toast.error(`${label} ${limit.min} ile ${limit.max} arasında bir tam sayı olmalı.`);
        return;
      }
    }
    const body: Record<string, number> = {};
    if (cellPrice !== data.cellPrice) body.cellPrice = cellPrice;
    if (selectionSec * 1000 !== data.selectionMs) body.selectionMs = selectionSec * 1000;
    if (waitSec * 1000 !== data.waitMs) body.waitMs = waitSec * 1000;
    if (resultSec * 1000 !== data.resultMs) body.resultMs = resultSec * 1000;
    if (minParticipants !== data.minParticipants) body.minParticipants = minParticipants;
    if (extraJoinSec * 1000 !== data.extraJoinMs) body.extraJoinMs = extraJoinSec * 1000;
    if (Object.keys(body).length === 0) {
      toast.info("Değiştirilecek bir ayar yok.");
      return;
    }
    setGameSaving(true);
    try {
      await api("/api/admin/settings", body);
      toast.success("Oyun ayarları kaydedildi. Değişiklikler yeni elde geçerli olur.");
      setGameDraft(null);
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setGameSaving(false);
    }
  }

  async function saveCapacity(event: FormEvent) {
    event.preventDefault();
    if (!data || !capacityDirty) return;
    if (capacityBase === null || capacityPer === null || capacityMax === null || capacityTotalAuto === null) {
      toast.error("Kapasite ve kutu alanları tam sayı olmalı.");
      return;
    }
    const checks: [string, number, { min: number; max: number }][] = [
      ["Başlangıç katılımcı sayısı", capacityBase, LIMITS.baseParticipantCount],
      ["Katılımcı başına kare", capacityPer, LIMITS.boxesPerParticipant],
      ["Oyuncu başına en fazla kare", capacityMax, LIMITS.maxBoxesPerPlayer],
      ["Toplam otomatik kutu sayısı", capacityTotalAuto, LIMITS.totalAutoBoxes],
    ];
    for (const [label, value, limit] of checks) {
      if (value < limit.min || value > limit.max) {
        toast.error(`${label} ${limit.min} ile ${limit.max} arasında bir tam sayı olmalı.`);
        return;
      }
    }
    const body: Record<string, number | string | boolean> = {};
    if (capacityBase !== data.baseParticipantCount) body.baseParticipantCount = capacityBase;
    if (capacityPer !== data.boxesPerParticipant) body.boxesPerParticipant = capacityPer;
    if (capacityMax !== data.maxBoxesPerPlayer) body.maxBoxesPerPlayer = capacityMax;
    if (capacityTotalAuto !== data.totalAutoBoxes) body.totalAutoBoxes = capacityTotalAuto;
    if (capacity.numbering !== data.boxNumberingMethod) body.boxNumberingMethod = capacity.numbering;
    if (capacity.freeSelection !== data.allowFreeBoxSelection) body.allowFreeBoxSelection = capacity.freeSelection;
    if (Object.keys(body).length === 0) {
      toast.info("Değiştirilecek bir ayar yok.");
      return;
    }
    setCapacitySaving(true);
    try {
      await api("/api/admin/settings", body);
      toast.success("Dinamik kutu kapasitesi kaydedildi. Değişiklikler yeni ellerde geçerli olur.");
      setCapacityDraft(null);
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setCapacitySaving(false);
    }
  }

  async function saveDistribution(event: FormEvent) {
    event.preventDefault();
    if (!data || !distributionDirty) return;
    if (!distributionRatios) {
      toast.error("Kaydetmek için her iki grupta oranların toplamı 100 olmalı.");
      return;
    }
    setDistributionSaving(true);
    try {
      await api("/api/admin/settings", {
        winnerPercentage: distributionRatios.winnerPercentage,
        housePercentage: distributionRatios.housePercentage,
        carryPercentage: distributionRatios.carryPercentage,
        noWinnerHousePercentage: distributionRatios.noWinnerHousePercentage,
        noWinnerCarryPercentage: distributionRatios.noWinnerCarryPercentage,
        lucky1Percentage: distributionRatios.lucky1Percentage,
        lucky2Percentage: distributionRatios.lucky2Percentage,
        lucky3Percentage: distributionRatios.lucky3Percentage,
        tieBreakMethod: distributionRatios.tieBreakMethod,
        allowMultiPrize: distributionRatios.allowMultiPrize,
        winnerShareMethod: distributionRatios.winnerShareMethod,
      });
      toast.success("Ödül dağıtım algoritması kaydedildi. Yeni oranlar sonraki ellerde geçerli olur.");
      setDistributionDraft(null);
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setDistributionSaving(false);
    }
  }

  function updateRule(key: string, patch: Partial<RuleDraft>) {
    setRules((list) => (list ?? serverRules).map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }

  function moveRule(index: number, direction: -1 | 1) {
    setRules((list) => {
      const base = [...(list ?? serverRules)];
      const target = index + direction;
      if (target < 0 || target >= base.length) return base;
      [base[index], base[target]] = [base[target], base[index]];
      return base;
    });
  }

  function addRule() {
    setRules((list) => [
      ...(list ?? serverRules),
      { key: `new-${Date.now()}-${Math.floor(Math.random() * 1e6)}`, id: null, text: "", isActive: true },
    ]);
  }

  function removeRule(key: string) {
    setRules((list) => (list ?? serverRules).filter((r) => r.key !== key));
  }

  async function saveRules(event: FormEvent) {
    event.preventDefault();
    if (!rulesDirty) return;
    const list = rules ?? serverRules;
    if (list.some((r) => !r.text.trim())) {
      toast.error("Boş kural kaydı olamaz. Metin girin veya kuralı silin.");
      return;
    }
    if (list.some((r) => r.text.trim().length > 500)) {
      toast.error("Kural metni en fazla 500 karakter olabilir.");
      return;
    }
    setRulesSaving(true);
    try {
      await api("/api/admin/info-rules", {
        rules: list.map((r) => ({ id: r.id, text: r.text.trim(), isActive: r.isActive })),
      });
      toast.success("Bilgilendirme kuralları kaydedildi.");
      setRules(null);
      reloadRules();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setRulesSaving(false);
    }
  }

  return (
    <>
      <PageHeader title="Ayarlar" description="Oyun, bakım, ödeme ve bilgilendirme ayarları. Değişiklikler Supabase'e kaydedilir." />
      {error && (
        <div className="mb-3 overflow-hidden rounded-lg">
          <ErrorNote message={error} onRetry={reload} />
        </div>
      )}

      <div className="grid max-w-5xl gap-4 md:grid-cols-2">
        <section className="panel p-5">
          <h2 className="text-sm font-extrabold text-gold">Turlar</h2>
          <div className="mt-3 flex items-center gap-3">
            <span className={`h-3 w-3 rounded-full ${data.running ? "animate-pulse bg-gold" : "bg-alert"}`} aria-hidden />
            <span className="text-2xl font-black text-gold">{data.running ? "Çalışıyor" : "Durduruldu"}</span>
          </div>
          <p className="mt-1 text-sm text-ink/65">
            {roundActive
              ? `Aktif el #${roundActive.id} · ${PHASE_LABELS[roundActive.phase]}${data.running ? "" : " · bu el tamamlanınca oyun durur"}`
              : data.round
                ? `Son el #${data.round.id}`
                : "Henüz el açılmadı."}
          </p>
          <button type="button" className={`btn mt-4 w-full ${data.running ? "btn-danger" : "btn-gold"}`} onClick={() => setConfirming(true)}>
            {data.running ? <Square size={14} /> : <Play size={14} />}
            {data.running ? "Turları Durdur" : "Turları Başlat"}
          </button>
          <p className="mt-2 text-xs text-ink/50">Başlatma/durdurma işlemleri sistem loglarına kaydedilir.</p>
        </section>

        <section className="panel p-5">
          <h2 className="flex items-center gap-1.5 text-sm font-extrabold text-gold">
            <Wrench size={15} aria-hidden /> Bakım Modu
          </h2>
          <div className="mt-3 flex items-center gap-3">
            <span className={`h-3 w-3 rounded-full ${data.maintenanceMode ? "animate-pulse bg-alert" : "bg-gold"}`} aria-hidden />
            <span className={`text-2xl font-black ${data.maintenanceMode ? "text-alert" : "text-gold"}`}>
              {data.maintenanceMode ? "Bakımda" : "Kapalı"}
            </span>
          </div>
          <p className="mt-1 text-sm text-ink/65">
            Bakım modu açıkken üyeler kare satın alamaz ve yeni el başlatılmaz; oyun ekranında mesajınız gösterilir.
          </p>
          <button
            type="button"
            className={`btn mt-4 w-full ${data.maintenanceMode ? "btn-gold" : "btn-danger"}`}
            onClick={() => void toggleMaintenance()}
            disabled={maintBusy}
          >
            {maintBusy && <Spinner size={14} />}
            {data.maintenanceMode ? "Bakım Modunu Kapat" : "Bakım Modunu Aç"}
          </button>
          <form onSubmit={saveMaintenanceMessage} className="mt-4">
            <label className="block">
              <span className="field-label">Bakım mesajı</span>
              <input
                className="field"
                maxLength={300}
                placeholder="Örn. Kısa bir bakım çalışması yapıyoruz."
                value={maintMessage}
                onChange={(e) => setMaintDraft(e.target.value)}
              />
            </label>
            <button type="submit" className="btn btn-outline mt-2 w-full" disabled={!maintDirty || maintSaving}>
              {maintSaving ? <Spinner size={14} /> : <Save size={14} />}
              Mesajı Kaydet
            </button>
          </form>
        </section>

        <section className="panel p-5 md:col-span-2">
          <h2 className="flex items-center gap-1.5 text-sm font-extrabold text-gold">
            <Megaphone size={15} aria-hidden /> Kurpiyer Asistan
          </h2>
          <p className="mt-1 text-sm text-ink/65">
            Ana sayfadaki canlı kurpiyer asistanın sesli anlatımını ve görünürlüğünü buradan yönetin.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="rounded-md border border-line bg-black p-3">
              <div className="flex items-center gap-2">
                <span className={`h-3 w-3 rounded-full ${data.assistantVoice ? "bg-gold" : "bg-alert"}`} aria-hidden />
                <span className="font-extrabold">Sesli anlatım</span>
                <span className="ml-auto text-xs font-bold text-ink/60">{data.assistantVoice ? "Açık" : "Kapalı"}</span>
              </div>
              <p className="mt-1 text-xs text-ink/55">
                Kapatıldığında kurpiyer sessiz kalır; yazılı bildirim ve animasyonlar çalışmaya devam eder. Üyelerin
                hoparlör düğmesi yalnızca bu ayar açıkken sesi kullanabilir.
              </p>
              <button
                type="button"
                className={`btn mt-3 w-full ${data.assistantVoice ? "btn-danger" : "btn-gold"}`}
                onClick={() =>
                  void toggleAssistant(
                    { assistantVoice: !data.assistantVoice },
                    data.assistantVoice ? "Kurpiyer sesi kapatıldı." : "Kurpiyer sesi açıldı.",
                  )
                }
                disabled={assistantBusy}
              >
                {assistantBusy ? <Spinner size={14} /> : data.assistantVoice ? <VolumeX size={14} /> : <Volume2 size={14} />}
                {data.assistantVoice ? "Asistan Sesini Kapat" : "Asistan Sesini Aç"}
              </button>
            </div>
            <div className="rounded-md border border-line bg-black p-3">
              <div className="flex items-center gap-2">
                <span className={`h-3 w-3 rounded-full ${data.assistantHidden ? "bg-alert" : "bg-gold"}`} aria-hidden />
                <span className="font-extrabold">Asistan görünümü</span>
                <span className="ml-auto text-xs font-bold text-ink/60">{data.assistantHidden ? "Gizli" : "Görünür"}</span>
              </div>
              <p className="mt-1 text-xs text-ink/55">
                Gizlendiğinde kurpiyer asistan oyun ekranından tamamen kaldırılır ve sesli anlatım durur.
                Bilgilendirme kuralları etkilenmez.
              </p>
              <button
                type="button"
                className={`btn mt-3 w-full ${data.assistantHidden ? "btn-gold" : "btn-danger"}`}
                onClick={() =>
                  void toggleAssistant(
                    { assistantHidden: !data.assistantHidden },
                    data.assistantHidden ? "Kurpiyer asistan gösterildi." : "Kurpiyer asistan gizlendi.",
                  )
                }
                disabled={assistantBusy}
              >
                {assistantBusy ? <Spinner size={14} /> : data.assistantHidden ? <Eye size={14} /> : <EyeOff size={14} />}
                {data.assistantHidden ? "Asistanı Göster" : "Asistanı Gizle"}
              </button>
            </div>
          </div>
          <p className="mt-2 text-xs text-ink/50">Değişiklikler anında oyun ekranına yansır ve sistem loglarına kaydedilir.</p>
        </section>

        <form onSubmit={saveWithdrawMode} className="panel p-5 md:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-1.5 text-sm font-extrabold text-gold">
              <Banknote size={15} aria-hidden /> Para Çekme Talepleri
            </h2>
            {withdrawDirty && <Badge tone="gold">Kaydedilmemiş değişiklik</Badge>}
          </div>
          <p className="mt-1 text-sm text-ink/65">
            Üyelerin banka hesabına ne kadar kredi çekim talebi oluşturabileceğini seçin. Seçilen kapsam hem oyuncu
            panelindeki çekim limitini hem de yeni taleplerin kontrolünü belirler.
          </p>
          <div className="mt-4 grid gap-3 md:grid-cols-3" role="radiogroup" aria-label="Çekim kapsamı">
            {(Object.keys(WITHDRAW_MODES) as WithdrawMode[]).map((mode) => {
              const selected = withdrawMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setWithdrawDraft(mode)}
                  className={`rounded-md border p-3 text-left transition-colors ${
                    selected ? "border-gold bg-gold/10" : "border-line bg-black hover:border-gold/50"
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <span
                      className={`grid h-4 w-4 place-items-center rounded-full border ${selected ? "border-gold" : "border-ink/40"}`}
                      aria-hidden
                    >
                      {selected && <span className="h-2 w-2 rounded-full bg-gold" />}
                    </span>
                    <span className={`text-sm font-extrabold ${selected ? "text-gold" : "text-ink"}`}>
                      {WITHDRAW_MODES[mode]}
                    </span>
                  </span>
                  <span className="mt-1.5 block text-xs text-ink/60">{WITHDRAW_MODE_DESCRIPTIONS[mode]}</span>
                  {mode === data.withdrawMode && (
                    <span className="mt-1.5 inline-block text-[11px] font-bold text-ink/50">Şu anki ayar</span>
                  )}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-ink/55">
            Bekleyen çekim talepleri bu limitten düşülür; onaylanan talep üyenin bakiyesinden düşülür ve “Para Çekme”
            işlemi olarak kaydedilir. Banka transferini yönetici olarak siz yaparsınız.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button type="submit" className="btn btn-gold" disabled={!withdrawDirty || withdrawSaving}>
              {withdrawSaving ? <Spinner size={14} /> : <Save size={14} />}
              Kaydet
            </button>
            {withdrawDraft !== null && (
              <button type="button" className="btn btn-outline" onClick={() => setWithdrawDraft(null)} disabled={withdrawSaving}>
                Geri al
              </button>
            )}
            <Link href="/admin/cekim-talepleri" className="btn btn-outline ml-auto">
              <Banknote size={14} /> Çekim Taleplerini Aç
            </Link>
          </div>
        </form>

        <form onSubmit={saveGame} className="panel p-5 md:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-gold">Oyun Ayarları</h2>
            {gameDirty && <Badge tone="gold">Kaydedilmemiş değişiklik</Badge>}
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="block">
              <span className="field-label">Kare fiyatı (kredi)</span>
              <input
                className="field"
                type="number"
                min={LIMITS.cellPrice.min}
                max={LIMITS.cellPrice.max}
                value={game.cellPrice}
                onChange={(e) => setGameDraft({ ...game, cellPrice: e.target.value })}
              />
            </label>
            <label className="block">
              <span className="field-label">Minimum katılımcı sayısı</span>
              <input
                className="field"
                type="number"
                min={LIMITS.minParticipants.min}
                max={LIMITS.minParticipants.max}
                value={game.minParticipants}
                onChange={(e) => setGameDraft({ ...game, minParticipants: e.target.value })}
              />
            </label>
            <label className="block">
              <span className="field-label">Ek katılım süresi (saniye)</span>
              <input
                className="field"
                type="number"
                min={LIMITS.extraJoinMs.min / 1000}
                max={LIMITS.extraJoinMs.max / 1000}
                value={game.extraJoinSec}
                onChange={(e) => setGameDraft({ ...game, extraJoinSec: e.target.value })}
              />
              <span className="mt-1 block text-xs text-ink/50">
                Minimum katılımcıya ulaşıldıktan sonra yeni oyuncuların katılabileceği süre; bu sürede kare seçimi kapalıdır.
              </span>
            </label>
            <label className="block">
              <span className="field-label">Seçim süresi (saniye)</span>
              <input
                className="field"
                type="number"
                min={LIMITS.selectionMs.min / 1000}
                max={LIMITS.selectionMs.max / 1000}
                value={game.selectionSec}
                onChange={(e) => setGameDraft({ ...game, selectionSec: e.target.value })}
              />
            </label>
            <label className="block">
              <span className="field-label">Katılımcı bekleme süresi (saniye)</span>
              <input
                className="field"
                type="number"
                min={LIMITS.waitMs.min / 1000}
                max={LIMITS.waitMs.max / 1000}
                value={game.waitSec}
                onChange={(e) => setGameDraft({ ...game, waitSec: e.target.value })}
              />
            </label>
            <label className="block">
              <span className="field-label">Sonuç ekranı süresi (saniye)</span>
              <input
                className="field"
                type="number"
                min={LIMITS.resultMs.min / 1000}
                max={LIMITS.resultMs.max / 1000}
                value={game.resultSec}
                onChange={(e) => setGameDraft({ ...game, resultSec: e.target.value })}
              />
            </label>
          </div>
          <p className="mt-2 text-xs text-ink/55">
            Katılım aşaması, katılımcı sayısı minimuma ulaşana kadar süre sınırı olmadan açık kalır. Minimum sağlanınca{" "}
            {Number.isFinite(Number(game.extraJoinSec)) ? Number(game.extraJoinSec) : "—"} sn ek katılım süresi başlar; bu sürede
            yeni oyuncular katılabilir, kare seçimi kapalıdır. Süre bitince otomatik kutular dağıtılır ve seçim süresi başlar.
            Satın alma açıldıktan sonra minimum katılımcı yükseltilmişse ve seçim süresi dolduğunda katılımcı sayısı minimumun
            altındaysa el iptal edilir, kare kredileri iade edilir ve yeni el açılır. Değişiklikler bir sonraki elde geçerli olur.
            Toplam el süresi:{" "}
            {Number.isFinite(Number(game.selectionSec)) && Number.isFinite(Number(game.waitSec)) && Number.isFinite(Number(game.resultSec))
              ? `${Number(game.selectionSec) + Number(game.waitSec) + Number(game.resultSec)} sn`
              : "—"}
            .
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button type="submit" className="btn btn-gold" disabled={!gameDirty || gameSaving}>
              {gameSaving ? <Spinner size={14} /> : <Save size={14} />}
              Kaydet
            </button>
            {gameDraft && (
              <button type="button" className="btn btn-outline" onClick={() => setGameDraft(null)} disabled={gameSaving}>
                Geri al
              </button>
            )}
            <span className="ml-auto text-[11px] text-ink/45">Son değişiklik: {formatDateTime(data.updatedAt)}</span>
          </div>
        </form>

        <form onSubmit={saveCapacity} className="panel p-5 md:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-1.5 text-sm font-extrabold text-gold">
              <Grid3x3 size={15} aria-hidden /> Kutu Kapasitesi ve Otomatik Dağıtım
            </h2>
            {capacityDirty && <Badge tone="gold">Kaydedilmemiş değişiklik</Badge>}
          </div>
          <p className="mt-1 text-sm text-ink/65">
            Tablo kapasitesi katılımcı sayısına göre otomatik büyür:{" "}
            <strong className="text-ink/85">
              kapasite = başlangıç × katılımcı başına + max(0, katılımcı − başlangıç) × katılımcı başına
            </strong>
            . Başlangıç kapasitesi: {formatNumber(data.baseParticipantCount)} katılımcı × {formatNumber(data.boxesPerParticipant)}{" "}
            kare = {formatNumber(data.baseParticipantCount * data.boxesPerParticipant)} kare.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <label className="block">
              <span className="field-label">Başlangıç katılımcı sayısı</span>
              <input
                className="field"
                type="number"
                min={LIMITS.baseParticipantCount.min}
                max={LIMITS.baseParticipantCount.max}
                value={capacity.base}
                onChange={(e) => setCapacityDraft({ ...capacity, base: e.target.value })}
              />
              <span className="mt-1 block text-xs text-ink/50">Bu katılımcı sayısına kadar tablo başlangıç kapasitesindedir.</span>
            </label>
            <label className="block">
              <span className="field-label">Katılımcı başına kare</span>
              <input
                className="field"
                type="number"
                min={LIMITS.boxesPerParticipant.min}
                max={LIMITS.boxesPerParticipant.max}
                value={capacity.per}
                onChange={(e) => setCapacityDraft({ ...capacity, per: e.target.value })}
              />
              <span className="mt-1 block text-xs text-ink/50">25, 30, 50, 100 gibi değerler girilebilir.</span>
            </label>
            <label className="block">
              <span className="field-label">Oyuncu başına en fazla kare</span>
              <input
                className="field"
                type="number"
                min={LIMITS.maxBoxesPerPlayer.min}
                max={LIMITS.maxBoxesPerPlayer.max}
                value={capacity.max}
                onChange={(e) => setCapacityDraft({ ...capacity, max: e.target.value })}
              />
              <span className="mt-1 block text-xs text-ink/50">Toplam kapasiteden bağımsız kişisel satın alma sınırı.</span>
            </label>
            <label className="block">
              <span className="field-label">Toplam otomatik kutu sayısı</span>
              <input
                className="field"
                type="number"
                min={LIMITS.totalAutoBoxes.min}
                max={LIMITS.totalAutoBoxes.max}
                value={capacity.totalAuto}
                onChange={(e) => setCapacityDraft({ ...capacity, totalAuto: e.target.value })}
              />
              <span className="mt-1 block text-xs text-ink/50">
                Ek katılım bitince katılımcılara eşit dağıtılacak toplam kutu (katılımcı başına hak = min(katılımcı başına kare,
                toplam ÷ katılımcı, kişisel sınır)).
              </span>
            </label>
            <label className="block">
              <span className="field-label">Kutu numaralandırma yöntemi</span>
              <select
                className="field"
                value={capacity.numbering}
                onChange={(e) => setCapacityDraft({ ...capacity, numbering: e.target.value as BoxNumberingMethod })}
              >
                {(Object.keys(BOX_NUMBERING_METHODS) as BoxNumberingMethod[]).map((method) => (
                  <option key={method} value={method}>
                    {BOX_NUMBERING_METHODS[method]}
                  </option>
                ))}
              </select>
              <span className="mt-1 block text-xs text-ink/50">
                Sıralı: 1'den başlayarak sırayla; rastgele: boş kutulardan rastgele seçilir.
              </span>
            </label>
            <div className="rounded-md border border-line bg-black p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="field-label !mb-0">Boşta kutu seçimine izin ver</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={capacity.freeSelection}
                  onClick={() => setCapacityDraft({ ...capacity, freeSelection: !capacity.freeSelection })}
                  className={`rounded-md border px-2 py-1 text-xs font-extrabold ${
                    capacity.freeSelection ? "border-gold bg-gold/10 text-gold" : "border-line text-ink/60"
                  }`}
                >
                  {capacity.freeSelection ? "Açık" : "Kapalı"}
                </button>
              </div>
              <span className="mt-1 block text-xs text-ink/50">
                Açıkken oyuncular otomatik hakları dışında kalan boş kareleri seçim süresince manuel veya rastgele alabilir.
              </span>
            </div>
          </div>
          {capacityPreview.length > 0 && (
            <div className="mt-4 rounded-md border border-line bg-black p-3">
              <div className="eyebrow">Kapasite önizlemesi</div>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {capacityPreview.map((item) => (
                  <div key={item.participants} className="rounded-md border border-line bg-panel px-2.5 py-2">
                    <div className="text-[10px] font-bold uppercase text-ink/50">{formatNumber(item.participants)} katılımcı</div>
                    <div className="text-base font-black text-gold tabular-nums">{formatNumber(item.capacity)} kare</div>
                    {item.quota !== null && (
                      <div className="text-[11px] font-semibold text-ink/60">Otomatik: kişi başı {item.quota} kutu</div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
          <p className="mt-2 text-xs text-ink/55">
            Satılmış kareler ve sahipleri kapasite büyürken değişmez; aynı kare ikinci kez satılamaz. Ek katılım süresi bitince
            her katılımcıya katılım sırasına göre eşit otomatik kutu hakkı tanımlanır (örnek: 10 katılımcı × 5 = 50 otomatik kutu,
            kişi başı 5). Bakiye yetersizse oyuncu alabildiği kadar otomatik kutu alır. Otomatik haklar dışında kalan boş kareler
            seçim süresince boşta kutu seçimi açıksa manuel veya rastgele alınabilir. Değişiklikler yalnızca yeni ellerde geçerli
            olur; devam eden elde kapasite, dağıtım ve satın alma sınırı korunur.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button type="submit" className="btn btn-gold" disabled={!capacityDirty || capacitySaving}>
              {capacitySaving ? <Spinner size={14} /> : <Save size={14} />}
              Kaydet
            </button>
            {capacityDraft !== null && (
              <button type="button" className="btn btn-outline" onClick={() => setCapacityDraft(null)} disabled={capacitySaving}>
                Geri al
              </button>
            )}
            <span className="ml-auto text-[11px] text-ink/45">
              Kayıtlı: {formatNumber(data.baseParticipantCount)} katılımcı × {formatNumber(data.boxesPerParticipant)} kare ·
              oyuncu başına en fazla {formatNumber(data.maxBoxesPerPlayer)} kare · toplam otomatik {formatNumber(data.totalAutoBoxes)}{" "}
              kutu · {BOX_NUMBERING_METHODS[data.boxNumberingMethod]} · boşta seçim {data.allowFreeBoxSelection ? "açık" : "kapalı"}
            </span>
          </div>
        </form>

        <form onSubmit={saveDistribution} className="panel p-5 md:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-1.5 text-sm font-extrabold text-gold">
              <Coins size={15} aria-hidden /> Ödül Dağıtım Algoritması
            </h2>
            {distributionDirty && <Badge tone="gold">Kaydedilmemiş değişiklik</Badge>}
          </div>
          <p className="mt-1 text-sm text-ink/65">
            Dağıtım tabanı = eldeki toplam kutu satışı + önceki ellerden devreden ödül havuzu. Güncel ödül havuzu:{" "}
            <strong className="text-gold">{formatNumber(data.prizePool)} kredi</strong>; bir sonraki elin tabanına eklenir.
          </p>
          <div className="mt-4 grid gap-3 lg:grid-cols-2">
            <div className="rounded-md border border-line bg-black p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-extrabold uppercase tracking-wide text-gold">A. Tam isabet (çekilen kare seçilmişse)</h3>
                <Badge tone={winValid ? "gold" : "alert"}>
                  Toplam: {winSum}% · {winValid ? "uygun" : "100 olmalı"}
                </Badge>
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <label className="block">
                  <span className="field-label">Oyuncuya %</span>
                  <input
                    className="field"
                    type="number"
                    min={0}
                    max={100}
                    value={distribution.winner}
                    onChange={(e) => setDistributionDraft({ ...distribution, winner: e.target.value })}
                  />
                </label>
                <label className="block">
                  <span className="field-label">Kasaya %</span>
                  <input
                    className="field"
                    type="number"
                    min={0}
                    max={100}
                    value={distribution.house}
                    onChange={(e) => setDistributionDraft({ ...distribution, house: e.target.value })}
                  />
                </label>
                <label className="block">
                  <span className="field-label">Ödül havuzuna %</span>
                  <input
                    className="field"
                    type="number"
                    min={0}
                    max={100}
                    value={distribution.carry}
                    onChange={(e) => setDistributionDraft({ ...distribution, carry: e.target.value })}
                  />
                </label>
              </div>
              <label className="mt-3 block">
                <span className="field-label">Birden fazla kazanan varsa</span>
                <select
                  className="field"
                  value={distribution.winnerShare}
                  onChange={(e) => setDistributionDraft({ ...distribution, winnerShare: e.target.value as WinnerShareMethod })}
                >
                  {(Object.keys(WINNER_SHARE_METHODS) as WinnerShareMethod[]).map((method) => (
                    <option key={method} value={method}>
                      {WINNER_SHARE_METHODS[method]}
                    </option>
                  ))}
                </select>
              </label>
              <p className="mt-2 text-xs text-ink/55">
                Çekilen kare bir veya daha fazla oyuncuya aitse oyuncu payı bakiyelere eklenir (eşit paylaşımda kalan kuruşlar
                sırayla dağıtılır), kasa payı kasada kalır, havuz payı sonraki elin tabanına aktarılır.
              </p>
            </div>
            <div className="rounded-md border border-line bg-black p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-extrabold uppercase tracking-wide text-gold">B. Teselli (çekilen kare seçilmemişse)</h3>
                <Badge tone={noWinValid ? "gold" : "alert"}>
                  Toplam: {noWinSum}% · {noWinValid ? "uygun" : "100 olmalı"}
                </Badge>
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <label className="block">
                  <span className="field-label">Kasaya %</span>
                  <input
                    className="field"
                    type="number"
                    min={0}
                    max={100}
                    value={distribution.noWinnerHouse}
                    onChange={(e) => setDistributionDraft({ ...distribution, noWinnerHouse: e.target.value })}
                  />
                </label>
                <label className="block">
                  <span className="field-label">1. talihliye %</span>
                  <input
                    className="field"
                    type="number"
                    min={0}
                    max={100}
                    value={distribution.lucky1}
                    onChange={(e) => setDistributionDraft({ ...distribution, lucky1: e.target.value })}
                  />
                </label>
                <label className="block">
                  <span className="field-label">2. talihliye %</span>
                  <input
                    className="field"
                    type="number"
                    min={0}
                    max={100}
                    value={distribution.lucky2}
                    onChange={(e) => setDistributionDraft({ ...distribution, lucky2: e.target.value })}
                  />
                </label>
                <label className="block">
                  <span className="field-label">3. talihliye %</span>
                  <input
                    className="field"
                    type="number"
                    min={0}
                    max={100}
                    value={distribution.lucky3}
                    onChange={(e) => setDistributionDraft({ ...distribution, lucky3: e.target.value })}
                  />
                </label>
                <label className="block">
                  <span className="field-label">Ödül havuzuna %</span>
                  <input
                    className="field"
                    type="number"
                    min={0}
                    max={100}
                    value={distribution.noWinnerCarry}
                    onChange={(e) => setDistributionDraft({ ...distribution, noWinnerCarry: e.target.value })}
                  />
                </label>
                <label className="block">
                  <span className="field-label">Eşit uzaklık dağıtım yöntemi</span>
                  <select
                    className="field"
                    value={distribution.tieBreak}
                    onChange={(e) => setDistributionDraft({ ...distribution, tieBreak: e.target.value as TieBreakMethod })}
                  >
                    {(Object.keys(TIE_BREAK_METHODS) as TieBreakMethod[]).map((method) => (
                      <option key={method} value={method}>
                        {TIE_BREAK_METHODS[method]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="mt-3 flex items-center justify-between gap-2 rounded-md border border-line bg-panel px-3 py-2">
                <span className="text-xs font-bold text-ink/80">Bir oyuncu birden fazla ödül alabilsin</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={distribution.allowMulti}
                  onClick={() => setDistributionDraft({ ...distribution, allowMulti: !distribution.allowMulti })}
                  className={`rounded-md border px-2 py-1 text-xs font-extrabold ${
                    distribution.allowMulti ? "border-gold bg-gold/10 text-gold" : "border-line text-ink/60"
                  }`}
                >
                  {distribution.allowMulti ? "Açık" : "Kapalı"}
                </button>
              </div>
              <p className="mt-2 text-xs text-ink/55">
                Çekilen kare boşta kaldıysa 1./2./3. talihli, çekilen kareye sayısal olarak en yakın seçilmiş karelerdir
                (uzaklık = |kare − çekilen|). Kapalıyken bir oyuncu yalnızca tek ödül alır; boş kalan ödül payı havuza eklenir.
              </p>
            </div>
          </div>
          <div className="mt-4 rounded-md border border-line bg-black p-3 text-xs">
            <div className="eyebrow">Örnek dağıtım (taban 1.000 satış + 500 ödül havuzu = 1.500 kredi)</div>
            {distributionExample ? (
              <ul className="mt-2 space-y-1 text-ink/80">
                <li>
                  <strong className="text-gold">Tam isabet:</strong> oyunculara{" "}
                  {formatNumber(distributionExample.winner.winnerPayout)} · kasaya{" "}
                  {formatNumber(distributionExample.winner.houseAmount)} · havuza{" "}
                  {formatNumber(distributionExample.winner.carryAmount)}
                </li>
                <li>
                  <strong className="text-gold">Teselli:</strong> kasaya{" "}
                  {formatNumber(distributionExample.noWinner.houseAmount)} · 1. talihliye{" "}
                  {formatNumber(distributionExample.noWinner.lucky1)} · 2. talihliye{" "}
                  {formatNumber(distributionExample.noWinner.lucky2)} · 3. talihliye{" "}
                  {formatNumber(distributionExample.noWinner.lucky3)} · havuza{" "}
                  {formatNumber(distributionExample.noWinner.carryAmount)}
                </li>
              </ul>
            ) : (
              <p className="mt-2 font-semibold text-[#ff928b]">
                Örnek hesaplama için her iki grupta oranlar 0–100 arasında olmalı ve toplamı 100 yapmalıdır.
              </p>
            )}
          </div>
          <p className="mt-2 text-xs text-ink/55">
            Küsuratlar (kalan krediler) ödül havuzuna eklenir; tam isabette oyuncu + kasa + havuz, tesellide kasa + talihliler +
            havuz toplamı her zaman dağıtım tabanına eşittir. Çekiliş, tanımlı tüm kareler (seçilmiş veya seçilmemiş) arasından
            eşit olasılıkla sunucu tarafında güvenli rastgelelikle tek bir kare olarak belirlenir. Her el kendi oran ve yöntem
            fotoğrafını saklar; devam eden elde ayarlar değişmez, yeni ayarlar sonraki ellerde geçerli olur.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button type="submit" className="btn btn-gold" disabled={!distributionDirty || !distributionValid || distributionSaving}>
              {distributionSaving ? <Spinner size={14} /> : <Save size={14} />}
              Kaydet
            </button>
            {distributionDraft !== null && (
              <button type="button" className="btn btn-outline" onClick={() => setDistributionDraft(null)} disabled={distributionSaving}>
                Geri al
              </button>
            )}
            <span className="ml-auto text-[11px] text-ink/45">
              Kayıtlı: Tam isabet %{data.winnerPercentage} / %{data.housePercentage} / %{data.carryPercentage} · Teselli: kasa %
              {data.noWinnerHousePercentage} · 1. %{data.lucky1Percentage} · 2. %{data.lucky2Percentage} · 3. %{data.lucky3Percentage}{" "}
              · havuz %{data.noWinnerCarryPercentage}
            </span>
          </div>
        </form>

        <form onSubmit={saveInfo} className="panel p-5 md:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-gold">Bilgilendirme Linki ve Ödeme Notu</h2>
            {infoDirty && <Badge tone="gold">Kaydedilmemiş değişiklik</Badge>}
          </div>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <label className="block">
              <span className="field-label">Bilgilendirme bağlantısı (URL)</span>
              <input
                className="field"
                type="url"
                placeholder="https://…"
                maxLength={500}
                value={infoUrl}
                onChange={(e) => setInfoDraft(e.target.value)}
              />
              <span className="mt-1 block text-xs text-ink/50">
                Oyun ekranındaki “Bilgilendirme” panelinde düğme olarak görünür. Boşsa düğme gizlenir.
              </span>
            </label>
            <label className="block">
              <span className="field-label">Ödeme notu</span>
              <textarea
                className="field min-h-20 resize-y"
                maxLength={500}
                placeholder="Örn. Ödeme yaptıktan sonra referans numarasını girerek bildirim oluşturun."
                value={paymentNote}
                onChange={(e) => setNoteDraft(e.target.value)}
              />
              <span className="mt-1 block text-xs text-ink/50">
                Üyelerin “Kredi Yükle / Ödeme Bildir” penceresinin üstünde gösterilir.
              </span>
            </label>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button type="submit" className="btn btn-gold" disabled={!infoDirty || infoSaving}>
              {infoSaving ? <Spinner size={14} /> : <Save size={14} />}
              Kaydet
            </button>
            {data.infoUrl && (
              <a className="btn btn-outline" href={data.infoUrl} target="_blank" rel="noopener noreferrer">
                Bağlantıyı Aç <ExternalLink size={13} />
              </a>
            )}
            {(infoDraft !== null || noteDraft !== null) && (
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => {
                  setInfoDraft(null);
                  setNoteDraft(null);
                }}
                disabled={infoSaving}
              >
                Geri al
              </button>
            )}
          </div>
        </form>

        <form onSubmit={saveRules} className="panel p-5 md:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-gold">Bilgilendirme Kuralları</h2>
            <div className="flex items-center gap-2">
              {rulesDirty && <Badge tone="gold">Kaydedilmemiş değişiklik</Badge>}
              <button type="button" className="btn btn-outline btn-sm" onClick={addRule}>
                <Plus size={14} /> Yeni Kural Ekle
              </button>
            </div>
          </div>
          <p className="mt-2 text-xs text-ink/55">
            Ana sayfadaki “Bilgilendirme” panelinde yalnızca aktif kurallar bu sırayla gösterilir. Sıralamayı değiştirmek için okları kullanın.
          </p>
          {rulesError && (
            <div className="mt-3 overflow-hidden rounded-lg">
              <ErrorNote message={rulesError} onRetry={reloadRules} />
            </div>
          )}
          {!rulesData && !rulesError ? (
            <Loading label="Kurallar yükleniyor…" />
          ) : ruleList.length === 0 ? (
            <p className="mt-3 rounded-md border border-line bg-black px-3 py-4 text-center text-sm text-ink/55">
              Henüz kural yok. “Yeni Kural Ekle” ile ilk kuralı ekleyin.
            </p>
          ) : (
            <ul className="mt-3 space-y-2">
              {ruleList.map((rule, index) => (
                <li key={rule.key} className="flex flex-wrap items-start gap-2 rounded-md border border-line bg-black p-2 sm:flex-nowrap">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded bg-panel text-xs font-black text-gold tabular-nums">
                    {index + 1}
                  </span>
                  <textarea
                    className="field min-h-11 min-w-0 flex-1 resize-y text-sm"
                    rows={2}
                    maxLength={500}
                    placeholder="Kural metnini yazın…"
                    value={rule.text}
                    onChange={(e) => updateRule(rule.key, { text: e.target.value })}
                  />
                  <div className="flex shrink-0 flex-wrap items-center gap-1">
                    <button
                      type="button"
                      className={`btn btn-sm ${rule.isActive ? "btn-gold" : "btn-outline"}`}
                      title={rule.isActive ? "Aktif — tıklayınca pasif olur" : "Pasif — tıklayınca aktif olur"}
                      onClick={() => updateRule(rule.key, { isActive: !rule.isActive })}
                    >
                      {rule.isActive ? <Eye size={13} /> : <EyeOff size={13} />}
                      {rule.isActive ? "Aktif" : "Pasif"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm !px-2"
                      title="Yukarı taşı"
                      aria-label="Yukarı taşı"
                      disabled={index === 0}
                      onClick={() => moveRule(index, -1)}
                    >
                      <ArrowUp size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm !px-2"
                      title="Aşağı taşı"
                      aria-label="Aşağı taşı"
                      disabled={index === ruleList.length - 1}
                      onClick={() => moveRule(index, 1)}
                    >
                      <ArrowDown size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm !px-2 !text-[#ff928b]"
                      title="Kuralı sil"
                      aria-label="Kuralı sil"
                      onClick={() => removeRule(rule.key)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button type="submit" className="btn btn-gold" disabled={!rulesDirty || rulesSaving || !rulesData}>
              {rulesSaving ? <Spinner size={14} /> : <Save size={14} />}
              Kaydet
            </button>
            {rules !== null && (
              <button type="button" className="btn btn-outline" onClick={() => setRules(null)} disabled={rulesSaving}>
                Değişiklikleri Geri Al
              </button>
            )}
            <span className="ml-auto text-[11px] text-ink/45">
              {ruleList.filter((r) => r.isActive).length} aktif / {ruleList.length} kural
            </span>
          </div>
        </form>

        <section className="panel p-5 md:col-span-2">
          <h2 className="text-sm font-extrabold text-gold">Sabit Oyun Bilgileri</h2>
          <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            {[
              [
                "Başlangıç kapasitesi",
                `${formatNumber(data.baseParticipantCount)} × ${formatNumber(data.boxesPerParticipant)} = ${formatNumber(data.baseParticipantCount * data.boxesPerParticipant)} kare`,
              ],
              ["Katılımcı başına", `${formatNumber(data.boxesPerParticipant)} kare`],
              ["Oyuncu başına max", `${formatNumber(data.maxBoxesPerPlayer)} kare`],
              ["Kare fiyatı", `${formatNumber(data.cellPrice)} kredi`],
              ["Ödül (tam isabet)", `%${data.winnerPercentage} / %${data.housePercentage} / %${data.carryPercentage}`],
              [
                "Ödül (teselli)",
                `kasa %${data.noWinnerHousePercentage} · 1. %${data.lucky1Percentage} · 2. %${data.lucky2Percentage} · 3. %${data.lucky3Percentage} · havuz %${data.noWinnerCarryPercentage}`,
              ],
              ["Otomatik kutu", `toplam ${formatNumber(data.totalAutoBoxes)} · ${BOX_NUMBERING_METHODS[data.boxNumberingMethod]}`],
              ["Ek katılım süresi", `${Math.round(data.extraJoinMs / 1000)} sn`],
              ["Ödül havuzu", `${formatNumber(data.prizePool)} kredi`],
              ["El süresi", `${Math.round((data.selectionMs + data.waitMs + data.resultMs) / 1000)} sn`],
              ["Seçim", `${Math.round(data.selectionMs / 1000)} sn`],
              ["Bekleme", `${Math.round(data.waitMs / 1000)} sn`],
              ["Sonuç", `${Math.round(data.resultMs / 1000)} sn`],
              ["Min. katılımcı", `${data.minParticipants} kişi`],
            ].map(([label, value]) => (
              <div key={label} className="rounded-md border border-line bg-black px-3 py-2">
                <dt className="text-[10px] font-bold uppercase text-ink/50">{label}</dt>
                <dd className="font-extrabold">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-xs text-ink/60">
            Varsayılanlar: 50 katılımcı × 25 kare, kare {CELL_PRICE} kredi, tam isabet dağıtımı %70 / %20 / %10, teselli dağıtımı
            kasa %30 / 1. %30 / 2. %18 / 3. %12 / havuz %10, 30 sn ek katılım süresi, 50 otomatik kutu. Tüm oran ve yöntemler
            yukarıdaki formlardan değiştirilebilir. Krediler eğlence amaçlıdır; para çekme talepleri yönetici onayından sonra
            banka hesabına aktarılır.
          </p>
        </section>
      </div>

      <ConfirmDialog
        open={confirming}
        title={data.running ? "Turlar Durdurulsun mu?" : "Turlar Başlatılsın mı?"}
        confirmLabel={data.running ? "Durdur" : "Başlat"}
        danger={data.running}
        busy={switching}
        onConfirm={toggleRounds}
        onCancel={() => setConfirming(false)}
      >
        {data.running
          ? "Devam eden el normal şekilde sonuçlanır (veya iade edilir); ardından yeni el açılmaz."
          : "Yeni bir el hemen açılacak ve seçim süresi başlayacak."}
      </ConfirmDialog>
    </>
  );
}
