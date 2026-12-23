export type CapacityConfig = {
  baseParticipantCount: number;
  boxesPerParticipant: number;
};

export type DistributionRatios = {
  winnerPercentage: number;
  housePercentage: number;
  carryPercentage: number;
  noWinnerHousePercentage: number;
  noWinnerCarryPercentage: number;
};

export type DistributionBreakdown = {
  base: number;
  winnerPayout: number;
  houseAmount: number;
  carryAmount: number;
  poolAfter: number;
};

/** Initial table capacity: base participants × boxes per participant. */
export function initialCapacity(config: CapacityConfig): number {
  const base = Math.max(1, Math.floor(config.baseParticipantCount));
  const per = Math.max(1, Math.floor(config.boxesPerParticipant));
  return base * per;
}

/** initial + max(0, participants − base) × per, i.e. per × max(base, participants). */
export function capacityFor(participants: number, config: CapacityConfig): number {
  const base = Math.max(1, Math.floor(config.baseParticipantCount));
  const per = Math.max(1, Math.floor(config.boxesPerParticipant));
  const count = Math.max(0, Math.floor(participants));
  return per * Math.max(base, count);
}

/** Potential winner payout if the round were drawn now (display only). */
export function projectedPrize(sales: number, poolBefore: number, winnerPercentage: number): number {
  const base = Math.max(0, Math.floor(sales)) + Math.max(0, Math.floor(poolBefore));
  return Math.floor((base * Math.max(0, Math.floor(winnerPercentage))) / 100);
}

/**
 * Splits base = sales + poolBefore. Explicit shares are floored; any rounding remainder is
 * added to the prize pool so payout + house + carry always equals the base exactly.
 */
export function computeDistribution(
  sales: number,
  poolBefore: number,
  hasWinner: boolean,
  ratios: DistributionRatios,
): DistributionBreakdown {
  const base = Math.max(0, Math.floor(sales)) + Math.max(0, Math.floor(poolBefore));
  if (hasWinner) {
    const winnerPayout = Math.floor((base * Math.max(0, Math.floor(ratios.winnerPercentage))) / 100);
    const houseAmount = Math.floor((base * Math.max(0, Math.floor(ratios.housePercentage))) / 100);
    const carryAmount = base - winnerPayout - houseAmount;
    return { base, winnerPayout, houseAmount, carryAmount, poolAfter: carryAmount };
  }
  const houseAmount = Math.floor((base * Math.max(0, Math.floor(ratios.noWinnerHousePercentage))) / 100);
  const carryAmount = base - houseAmount;
  return { base, winnerPayout: 0, houseAmount, carryAmount, poolAfter: carryAmount };
}

/** Consolation (lucky 1/2/3) ratios used when the drawn square has no owner. */
export type ConsolationRatios = {
  housePercentage: number;
  lucky1Percentage: number;
  lucky2Percentage: number;
  lucky3Percentage: number;
  carryPercentage: number;
};

export type ConsolationSplit = {
  base: number;
  houseAmount: number;
  lucky1: number;
  lucky2: number;
  lucky3: number;
  carryAmount: number;
  poolAfter: number;
};

/**
 * Splits base = sales + poolBefore into house, three lucky shares and the prize pool carry.
 * Explicit shares are floored; any rounding remainder goes to the prize pool so the sum
 * always equals the base exactly.
 */
export function computeConsolation(
  sales: number,
  poolBefore: number,
  ratios: ConsolationRatios,
): ConsolationSplit {
  const base = Math.max(0, Math.floor(sales)) + Math.max(0, Math.floor(poolBefore));
  const pct = (value: number) => Math.max(0, Math.floor(value));
  const houseAmount = Math.floor((base * pct(ratios.housePercentage)) / 100);
  const lucky1 = Math.floor((base * pct(ratios.lucky1Percentage)) / 100);
  const lucky2 = Math.floor((base * pct(ratios.lucky2Percentage)) / 100);
  const lucky3 = Math.floor((base * pct(ratios.lucky3Percentage)) / 100);
  const carryAmount = Math.max(0, base - houseAmount - lucky1 - lucky2 - lucky3);
  return { base, houseAmount, lucky1, lucky2, lucky3, carryAmount, poolAfter: carryAmount };
}

/** Automatic boxes each participant gets: min(per participant, total auto / participants, max). */
export function autoQuota(
  participants: number,
  config: { boxesPerParticipant: number; totalAutoBoxes: number; maxBoxesPerPlayer?: number | null },
): number {
  if (participants <= 0) return 0;
  const per = Math.max(0, Math.floor(config.boxesPerParticipant));
  const total = Math.max(0, Math.floor(config.totalAutoBoxes));
  const max =
    config.maxBoxesPerPlayer === null || config.maxBoxesPerPlayer === undefined
      ? Number.MAX_SAFE_INTEGER
      : Math.max(0, Math.floor(config.maxBoxesPerPlayer));
  return Math.max(0, Math.min(per, Math.floor(total / participants), max));
}
