import { formatNumber } from "./format";
import type { RoundPayout, RoundPayoutPlace } from "./types";

export const PAYOUT_PLACE_LABELS: Record<RoundPayoutPlace, string> = {
  full: "Tam İsabet",
  lucky1: "1. Talihli",
  lucky2: "2. Talihli",
  lucky3: "3. Talihli",
};

export function consolationPayouts(payouts: RoundPayout[]) {
  return payouts.filter((payout) => payout.place !== "full");
}

export function consolationSpeech(payouts: RoundPayout[]) {
  return consolationPayouts(payouts)
    .map(
      (payout) =>
        `${PAYOUT_PLACE_LABELS[payout.place]} ${payout.username}, ${payout.cell} numara, ${formatNumber(payout.amount)} kredi`,
    )
    .join("; ");
}

export function consolationTotalFor(payouts: RoundPayout[], username: string | null) {
  if (!username) return 0;
  return consolationPayouts(payouts)
    .filter((payout) => payout.username === username)
    .reduce((total, payout) => total + payout.amount, 0);
}
