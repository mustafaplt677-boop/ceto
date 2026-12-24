import { eq } from "drizzle-orm";
import { db } from "@/db";
import { settings } from "@/db/schema";
import { handle, readBody, requireAdmin, text } from "@/lib/api";
import {
  BOX_NUMBERING_METHODS,
  isBoxNumberingMethod,
  isTieBreakMethod,
  isWinnerShareMethod,
  isWithdrawMode,
  LIMITS,
  phaseAt,
  TIE_BREAK_METHODS,
  WINNER_SHARE_METHODS,
  WITHDRAW_MODES,
} from "@/lib/constants";
import { ApiError } from "@/lib/errors";
import { getLatestRound, getSettings, invalidateSettingsCache, syncRounds } from "@/lib/game";
import { logEvent } from "@/lib/logs";
import { broadcast } from "@/lib/realtime";
import type { SettingsData } from "@/lib/types";

export const dynamic = "force-dynamic";

const NUMERIC_FIELDS = [
  ["cellPrice", "Kare fiyatı"],
  ["selectionMs", "Seçim süresi"],
  ["waitMs", "Bekleme süresi"],
  ["resultMs", "Sonuç süresi"],
  ["minParticipants", "Minimum katılımcı sayısı"],
  ["baseParticipantCount", "Başlangıç katılımcı sayısı"],
  ["boxesPerParticipant", "Katılımcı başına kare"],
  ["maxBoxesPerPlayer", "Oyuncu başına en fazla kare"],
  ["extraJoinMs", "Ek katılım süresi"],
  ["totalAutoBoxes", "Toplam otomatik kutu sayısı"],
] as const;

const PERCENT_FIELDS = [
  ["winnerPercentage", "Kazanan oranı"],
  ["housePercentage", "Kasa oranı (kazanan)"],
  ["carryPercentage", "Havuz oranı (kazanan)"],
  ["noWinnerHousePercentage", "Kasa oranı (teselli)"],
  ["noWinnerCarryPercentage", "Havuz oranı (teselli)"],
  ["lucky1Percentage", "1. talihli oranı"],
  ["lucky2Percentage", "2. talihli oranı"],
  ["lucky3Percentage", "3. talihli oranı"],
] as const;

function intInRange(value: unknown, min: number, max: number) {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isInteger(number) && number >= min && number <= max ? number : null;
}

async function snapshot(): Promise<SettingsData> {
  const [config, round] = await Promise.all([getSettings(), getLatestRound()]);
  const now = Date.now();
  return {
    running: config.roundsRunning,
    maintenanceMode: config.maintenanceMode,
    maintenanceMessage: config.maintenanceMessage,
    infoUrl: config.infoUrl,
    paymentNote: config.paymentNote,
    cellPrice: config.cellPrice,
    selectionMs: config.selectionMs,
    waitMs: config.waitMs,
    resultMs: config.resultMs,
    minParticipants: config.minParticipants,
    assistantVoice: config.assistantVoice,
    assistantHidden: config.assistantHidden,
    withdrawMode: isWithdrawMode(config.withdrawMode) ? config.withdrawMode : "balance",
    prizePool: config.prizePool,
    baseParticipantCount: config.baseParticipantCount,
    boxesPerParticipant: config.boxesPerParticipant,
    maxBoxesPerPlayer: config.maxBoxesPerPlayer,
    winnerPercentage: config.winnerPercentage,
    housePercentage: config.housePercentage,
    carryPercentage: config.carryPercentage,
    noWinnerHousePercentage: config.noWinnerHousePercentage,
    noWinnerCarryPercentage: config.noWinnerCarryPercentage,
    lucky1Percentage: config.lucky1Percentage,
    lucky2Percentage: config.lucky2Percentage,
    lucky3Percentage: config.lucky3Percentage,
    extraJoinMs: config.extraJoinMs,
    totalAutoBoxes: config.totalAutoBoxes,
    boxNumberingMethod: isBoxNumberingMethod(config.boxNumberingMethod) ? config.boxNumberingMethod : "sequential",
    allowFreeBoxSelection: config.allowFreeBoxSelection,
    tieBreakMethod: isTieBreakMethod(config.tieBreakMethod) ? config.tieBreakMethod : "lower_first",
    allowMultiPrize: config.allowMultiPrize,
    winnerShareMethod: isWinnerShareMethod(config.winnerShareMethod) ? config.winnerShareMethod : "equal",
    updatedAt: config.updatedAt.toISOString(),
    now,
    round: round
      ? {
          id: round.id,
          status: round.status,
          endsAt: round.endsAt.getTime(),
          phase: phaseAt(now, {
            selectionEndsAt: round.selectionEndsAt.getTime(),
            drawAt: round.drawAt.getTime(),
            endsAt: round.endsAt.getTime(),
            status: round.status,
            purchaseOpen: round.purchaseOpenedAt !== null,
          }),
        }
      : null,
  };
}

export async function GET() {
  return handle(async () => {
    await requireAdmin();
    await syncRounds();
    return snapshot();
  });
}

/**
 * Body may contain any of: running, maintenanceMode, maintenanceMessage, infoUrl, paymentNote,
 * cellPrice, selectionMs, waitMs, resultMs, minParticipants, assistantVoice, assistantHidden,
 * withdrawMode, baseParticipantCount, boxesPerParticipant, maxBoxesPerPlayer, winnerPercentage,
 * housePercentage, carryPercentage, noWinnerHousePercentage, noWinnerCarryPercentage.
 */
export async function POST(request: Request) {
  return handle(async () => {
    const body = await readBody(request);
    const admin = await requireAdmin();
    const current = await getSettings();
    const changes: Partial<typeof settings.$inferInsert> = {};
    const labels: string[] = [];
    let runningChange: boolean | null = null;

    if (typeof body.running === "boolean" && body.running !== current.roundsRunning) {
      changes.roundsRunning = body.running;
      runningChange = body.running;
    }

    if (typeof body.maintenanceMode === "boolean" && body.maintenanceMode !== current.maintenanceMode) {
      changes.maintenanceMode = body.maintenanceMode;
      labels.push(body.maintenanceMode ? "Bakım modu açıldı" : "Bakım modu kapatıldı");
    }

    if (body.maintenanceMessage !== undefined) {
      const message = text(body.maintenanceMessage, 300);
      if (message !== current.maintenanceMessage) {
        changes.maintenanceMessage = message;
        labels.push("Bakım mesajı güncellendi");
      }
    }

    if (body.paymentNote !== undefined) {
      const paymentNote = text(body.paymentNote, 500);
      if (paymentNote !== current.paymentNote) {
        changes.paymentNote = paymentNote;
        labels.push("Ödeme notu güncellendi");
      }
    }

    if (typeof body.assistantVoice === "boolean" && body.assistantVoice !== current.assistantVoice) {
      changes.assistantVoice = body.assistantVoice;
      labels.push(body.assistantVoice ? "Kurpiyer sesi açıldı" : "Kurpiyer sesi kapatıldı");
    }

    if (typeof body.assistantHidden === "boolean" && body.assistantHidden !== current.assistantHidden) {
      changes.assistantHidden = body.assistantHidden;
      labels.push(body.assistantHidden ? "Kurpiyer asistan gizlendi" : "Kurpiyer asistan gösterildi");
    }

    if (body.withdrawMode !== undefined) {
      if (!isWithdrawMode(body.withdrawMode)) throw new ApiError(400, "Geçersiz çekim kapsamı.");
      if (body.withdrawMode !== current.withdrawMode) {
        changes.withdrawMode = body.withdrawMode;
        labels.push(`Çekim kapsamı: ${WITHDRAW_MODES[body.withdrawMode]}`);
      }
    }

    if (body.infoUrl !== undefined) {
      const infoUrl = text(body.infoUrl, 500);
      if (infoUrl) {
        let protocol = "";
        try {
          protocol = new URL(infoUrl).protocol;
        } catch {
          // handled below
        }
        if (protocol !== "https:" && protocol !== "http:") {
          throw new ApiError(400, "Bağlantı http:// veya https:// ile başlayan geçerli bir adres olmalı.");
        }
      }
      if (infoUrl !== current.infoUrl) {
        changes.infoUrl = infoUrl;
        labels.push("Bilgilendirme bağlantısı güncellendi");
      }
    }

    for (const [key, label] of NUMERIC_FIELDS) {
      if (body[key] === undefined) continue;
      const limits = LIMITS[key];
      const value = intInRange(body[key], limits.min, limits.max);
      if (value === null) {
        throw new ApiError(400, `${label} ${limits.min} ile ${limits.max} arasında bir tam sayı olmalı.`);
      }
      if (value !== current[key]) {
        changes[key] = value;
        labels.push(label);
      }
    }

    // Prize distribution ratios: each 0..100, and both groups must add up to exactly 100.
    if (PERCENT_FIELDS.some(([key]) => body[key] !== undefined)) {
      const next = {
        winnerPercentage: current.winnerPercentage,
        housePercentage: current.housePercentage,
        carryPercentage: current.carryPercentage,
        noWinnerHousePercentage: current.noWinnerHousePercentage,
        noWinnerCarryPercentage: current.noWinnerCarryPercentage,
        lucky1Percentage: current.lucky1Percentage,
        lucky2Percentage: current.lucky2Percentage,
        lucky3Percentage: current.lucky3Percentage,
      };
      for (const [key, label] of PERCENT_FIELDS) {
        if (body[key] === undefined) continue;
        const value = intInRange(body[key], LIMITS[key].min, LIMITS[key].max);
        if (value === null) {
          throw new ApiError(400, `${label} 0 ile 100 arasında bir tam sayı olmalı.`);
        }
        next[key] = value;
      }
      if (body.winnerPercentage !== undefined || body.housePercentage !== undefined || body.carryPercentage !== undefined) {
        const sum = next.winnerPercentage + next.housePercentage + next.carryPercentage;
        if (sum !== 100) {
          throw new ApiError(400, `Tam isabette oranların toplamı 100 olmalı (şu an ${sum}).`);
        }
      }
      const consolationKeys = [
        "noWinnerHousePercentage",
        "noWinnerCarryPercentage",
        "lucky1Percentage",
        "lucky2Percentage",
        "lucky3Percentage",
      ] as const;
      if (consolationKeys.some((key) => body[key] !== undefined)) {
        const sum = consolationKeys.reduce((total, key) => total + next[key], 0);
        if (sum !== 100) {
          throw new ApiError(
            400,
            `Tam isabet olmadığında oranların toplamı 100 olmalı: kasa + 1. + 2. + 3. talihli + havuz (şu an ${sum}).`,
          );
        }
      }
      const changed = PERCENT_FIELDS.filter(([key]) => next[key] !== current[key]);
      if (changed.length > 0) {
        for (const [key] of changed) changes[key] = next[key];
        labels.push(
          `Tam isabet dağıtımı: %${next.winnerPercentage} oyuncu / %${next.housePercentage} kasa / %${next.carryPercentage} havuz`,
          `Teselli dağıtımı: %${next.noWinnerHousePercentage} kasa / %${next.lucky1Percentage} 1. talihli / %${next.lucky2Percentage} 2. talihli / %${next.lucky3Percentage} 3. talihli / %${next.noWinnerCarryPercentage} havuz`,
        );
      }
    }

    if (body.boxNumberingMethod !== undefined) {
      if (!isBoxNumberingMethod(body.boxNumberingMethod)) throw new ApiError(400, "Geçersiz kutu numaralandırma yöntemi.");
      if (body.boxNumberingMethod !== current.boxNumberingMethod) {
        changes.boxNumberingMethod = body.boxNumberingMethod;
        labels.push(`Kutu numaralandırma: ${BOX_NUMBERING_METHODS[body.boxNumberingMethod]}`);
      }
    }

    if (typeof body.allowFreeBoxSelection === "boolean" && body.allowFreeBoxSelection !== current.allowFreeBoxSelection) {
      changes.allowFreeBoxSelection = body.allowFreeBoxSelection;
      labels.push(body.allowFreeBoxSelection ? "Boşta kutu seçimine izin verildi" : "Boşta kutu seçimi kapatıldı");
    }

    if (body.tieBreakMethod !== undefined) {
      if (!isTieBreakMethod(body.tieBreakMethod)) throw new ApiError(400, "Geçersiz eşit uzaklık dağıtım yöntemi.");
      if (body.tieBreakMethod !== current.tieBreakMethod) {
        changes.tieBreakMethod = body.tieBreakMethod;
        labels.push(`Eşit uzaklık dağıtımı: ${TIE_BREAK_METHODS[body.tieBreakMethod]}`);
      }
    }

    if (typeof body.allowMultiPrize === "boolean" && body.allowMultiPrize !== current.allowMultiPrize) {
      changes.allowMultiPrize = body.allowMultiPrize;
      labels.push(body.allowMultiPrize ? "Bir oyuncu birden fazla ödül alabilir" : "Bir oyuncu tek ödül alabilir");
    }

    if (body.winnerShareMethod !== undefined) {
      if (!isWinnerShareMethod(body.winnerShareMethod)) throw new ApiError(400, "Geçersiz kazanan paylaşım yöntemi.");
      if (body.winnerShareMethod !== current.winnerShareMethod) {
        changes.winnerShareMethod = body.winnerShareMethod;
        labels.push(`Çoklu kazanan paylaşımı: ${WINNER_SHARE_METHODS[body.winnerShareMethod]}`);
      }
    }

    if (Object.keys(changes).length === 0) throw new ApiError(400, "Değiştirilecek bir ayar yok.");

    await db
      .update(settings)
      .set({ ...changes, updatedAt: new Date() })
      .where(eq(settings.id, 1));
    invalidateSettingsCache();

    if (runningChange !== null) {
      await logEvent({
        userId: admin.id,
        username: admin.username,
        actorRole: "admin",
        category: "game",
        action: runningChange ? "rounds_started" : "rounds_stopped",
        description: `${admin.username} turları ${runningChange ? "başlattı" : "durdurdu"}.`,
      });
    }
    if (labels.length > 0) {
      await logEvent({
        userId: admin.id,
        username: admin.username,
        actorRole: "admin",
        category: "settings",
        action: "settings_updated",
        description: `${admin.username} ayarları güncelledi: ${labels.join(", ")}.`,
        meta: { fields: labels },
      });
    }

    // Starting opens a new round at once; stopping lets the current round finish.
    await syncRounds();
    await Promise.all([broadcast("game", "refresh", {}), broadcast("admin", "refresh", {})]);
    return snapshot();
  });
}
