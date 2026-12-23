export const ROWS = 25;
export const COLS = 50;
export const CELL_COUNT = ROWS * COLS;
export const CELL_PRICE = 2;
export const DEFAULT_MIN_PARTICIPANTS = 5;

/** Dynamic table capacity: 0 below the minimum, then boxesPerParticipant × participants. */
export const DEFAULT_BASE_PARTICIPANTS = 50;
export const DEFAULT_BOXES_PER_PARTICIPANT = 25;
export const DEFAULT_MAX_BOXES_PER_PLAYER = 1250;

/** Prize distribution defaults: 70/20/10 when there is a winner, 30/30/18/12/10 when there is none. */
export const DEFAULT_DISTRIBUTION = {
  winnerPercentage: 70,
  housePercentage: 20,
  carryPercentage: 10,
  noWinnerHousePercentage: 30,
  noWinnerCarryPercentage: 10,
  lucky1Percentage: 30,
  lucky2Percentage: 18,
  lucky3Percentage: 12,
} as const;

/** Extra joining window: after the minimum is reached players may still join for 30 seconds. */
export const DEFAULT_EXTRA_JOIN_MS = 30_000;

export const BOX_NUMBERING_METHODS = {
  sequential: "Sıralı numaralandırma",
  random: "Rastgele numaralandırma",
} as const;
export type BoxNumberingMethod = keyof typeof BOX_NUMBERING_METHODS;

export const TIE_BREAK_METHODS = {
  lower_first: "Küçük kutu numarası öncelikli",
  higher_first: "Büyük kutu numarası öncelikli",
  share: "Eşit uzaklıktakiler payı eşit paylaşır",
} as const;
export type TieBreakMethod = keyof typeof TIE_BREAK_METHODS;

export const WINNER_SHARE_METHODS = {
  equal: "Kazananlar eşit paylaşır",
  first: "İlk kutu sahibi alır",
} as const;
export type WinnerShareMethod = keyof typeof WINNER_SHARE_METHODS;

export function isBoxNumberingMethod(value: unknown): value is BoxNumberingMethod {
  return typeof value === "string" && value in BOX_NUMBERING_METHODS;
}

export function isTieBreakMethod(value: unknown): value is TieBreakMethod {
  return typeof value === "string" && value in TIE_BREAK_METHODS;
}

export function isWinnerShareMethod(value: unknown): value is WinnerShareMethod {
  return typeof value === "string" && value in WINNER_SHARE_METHODS;
}

export const SELECTION_MS = 75_000;
export const WAIT_MS = 5_000;
export const RESULT_MS = 10_000;
export const ROUND_MS = SELECTION_MS + WAIT_MS + RESULT_MS;

/** Bounds for the admin-editable game settings. */
export const LIMITS = {
  cellPrice: { min: 1, max: 100_000 },
  selectionMs: { min: 5_000, max: 600_000 },
  waitMs: { min: 1_000, max: 60_000 },
  resultMs: { min: 1_000, max: 60_000 },
  minParticipants: { min: 2, max: CELL_COUNT },
  baseParticipantCount: { min: 2, max: 200 },
  boxesPerParticipant: { min: 5, max: 100 },
  maxBoxesPerPlayer: { min: 1, max: 100_000 },
  winnerPercentage: { min: 0, max: 100 },
  housePercentage: { min: 0, max: 100 },
  carryPercentage: { min: 0, max: 100 },
  noWinnerHousePercentage: { min: 0, max: 100 },
  noWinnerCarryPercentage: { min: 0, max: 100 },
  lucky1Percentage: { min: 0, max: 100 },
  lucky2Percentage: { min: 0, max: 100 },
  lucky3Percentage: { min: 0, max: 100 },
  extraJoinMs: { min: 0, max: 300_000 },
  totalAutoBoxes: { min: 0, max: 100_000 },
} as const;

export const WINNER_ANIMATION_MS = 5_000;
export const RANDOM_QUANTITIES = [1, 5, 10, 25] as const;
export const MAX_RANDOM = 25;
export const MAX_ADJUSTMENT = 1_000_000;

/** Custom header required on every state-changing request (CSRF protection). */
export const CLIENT_HEADER = "x-wt-client";

export type RoundStatus = "open" | "drawn" | "cancelled";
export type Phase = "selection" | "waiting" | "result" | "ended" | "cancelled";

export function phaseAt(
  now: number,
  round: { selectionEndsAt: number; drawAt: number; endsAt: number; status?: RoundStatus; purchaseOpen?: boolean },
): Phase {
  if (round.status === "cancelled") return "cancelled";
  // The joining phase ("Oyuna Katıl") has no deadline: it lasts until the minimum is reached.
  if (round.status === "open" && round.purchaseOpen === false) return "selection";
  if (now < round.selectionEndsAt) return "selection";
  if (now < round.drawAt) return "waiting";
  if (now < round.endsAt) return "result";
  return "ended";
}

export const PHASE_LABELS: Record<Phase, string> = {
  selection: "Seçim Süresi",
  waiting: "Bekleme",
  result: "Sonuç",
  ended: "Yeni El",
  cancelled: "İptal",
};

export const TX_TYPES = {
  load: "Bakiye Yükleme",
  deduct: "Bakiye Düşümü",
  purchase: "Kare Alımı",
  prize: "Ödül",
  refund: "İade",
  payment: "Ödeme Onayı",
  withdraw: "Para Çekme",
  password_reset: "Şifre Sıfırlama",
  status_change: "Durum Değişikliği",
} as const;

export type TxType = keyof typeof TX_TYPES;

/** Who performed a ledger entry: an administrator, the member buying, or the system. */
export function actorLabel(type: TxType, admin: string | null) {
  return admin ?? (type === "purchase" ? "Üye" : "Sistem");
}

export const PAYMENT_STATUS_LABELS = {
  pending: "Bekliyor",
  approved: "Onaylandı",
  rejected: "Reddedildi",
} as const;

export type PaymentStatus = keyof typeof PAYMENT_STATUS_LABELS;

/** How much of the balance members may request to withdraw, chosen in Back Office > Ayarlar. */
export const WITHDRAW_MODES = {
  investment: "Yatırım bakiyesi kadar",
  winnings: "Kazandığı bakiye kadar",
  balance: "Kalan bakiye (tümü)",
} as const;

export type WithdrawMode = keyof typeof WITHDRAW_MODES;

export function isWithdrawMode(value: unknown): value is WithdrawMode {
  return typeof value === "string" && value in WITHDRAW_MODES;
}

export const WITHDRAW_MODE_DESCRIPTIONS: Record<WithdrawMode, string> = {
  investment: "Üye yalnızca toplam yatırdığı (onaylı yükleme) kredi kadar çekim talep edebilir.",
  winnings: "Üye yalnızca oyunlarda ödül olarak kazandığı bakiye kadar çekim talep edebilir.",
  balance: "Üye mevcut kredi bakiyesinin tamamını (kalan bakiyesini) çekim talebine konu edebilir.",
};

export const SUPPORT_STATUS_LABELS = {
  open: "Açık",
  answered: "Cevaplandı",
  closed: "Kapatıldı",
} as const;

export type SupportStatus = keyof typeof SUPPORT_STATUS_LABELS;

export const LOG_CATEGORIES = {
  auth: "Kimlik Doğrulama",
  member: "Üye İşlemi",
  balance: "Bakiye",
  payment: "Ödeme",
  withdrawal: "Para Çekme",
  payment_method: "Ödeme Yöntemi",
  game: "Oyun",
  winner: "Kazanan",
  settings: "Sistem Ayarları",
  support: "Canlı Destek",
  error: "Sistem Hatası",
  system: "Sistem",
} as const;

export type LogCategory = keyof typeof LOG_CATEGORIES;
