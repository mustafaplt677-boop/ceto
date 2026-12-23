export type CapacityConfig = {
  minParticipants?: number;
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

/** No boxes exist before the minimum participant count is reached. */
export function initialCapacity(): number {
  return 0;
}

/** 0 below the minimum; then boxesPerParticipant × participants (grows with every join). */
export function capacityFor(participants: number, config: CapacityConfig): number {
  const per = Math.max(0, Math.floor(config.boxesPerParticipant));
  const count = Math.max(0, Math.floor(participants));
  const min = Math.max(0, Math.floor(config.minParticipants ?? 0));
  if (count < min) return 0;
  return per * count;
}

/** Potential winner payout if the round were drawn now (display only). */
export function projectedPrize(sales: number, poolBefore: number, winnerPercentage: number): number {
  const base = Math.max(0, Math.floor(sales)) + Math.max(0, Math.floor(poolBefore));
  return Math.floor((base * Math.max(0, Math.floor(winnerPercentage))) / 100);
}

/**
 * Splits base = sales + poolBefore. Explicit shares are floored. When the pool ratio is 0,
 * the rounding remainder goes to the house so the pool stays at 0; otherwise it is added
 * to the pool so payout + house + carry always equals the base exactly.
 */
export function computeDistribution(
  sales: number,
  poolBefore: number,
  hasWinner: boolean,
  ratios: DistributionRatios,
): DistributionBreakdown {
  const base = Math.max(0, Math.floor(sales)) + Math.max(0, Math.floor(poolBefore));
  const pct = (value: number) => Math.max(0, Math.floor(value));
  if (hasWinner) {
    const winnerPercentage = pct(ratios.winnerPercentage);
    const housePercentage = pct(ratios.housePercentage);
    const carryPercentage = pct(ratios.carryPercentage);
    const winnerPayout = Math.floor((base * winnerPercentage) / 100);
    const houseFloor = Math.floor((base * housePercentage) / 100);
    const carryFloor = Math.floor((base * carryPercentage) / 100);
    const remainder = Math.max(0, base - winnerPayout - houseFloor - carryFloor);
    const houseAmount = carryPercentage === 0 ? houseFloor + remainder : houseFloor;
    const carryAmount = carryPercentage === 0 ? 0 : carryFloor + remainder;
    return { base, winnerPayout, houseAmount, carryAmount, poolAfter: carryAmount };
  }
  const housePercentage = pct(ratios.noWinnerHousePercentage);
  const carryPercentage = pct(ratios.noWinnerCarryPercentage);
  const houseFloor = Math.floor((base * housePercentage) / 100);
  const carryFloor = Math.floor((base * carryPercentage) / 100);
  const remainder = Math.max(0, base - houseFloor - carryFloor);
  const houseAmount = carryPercentage === 0 ? houseFloor + remainder : houseFloor;
  const carryAmount = carryPercentage === 0 ? 0 : carryFloor + remainder;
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
 * Explicit shares are floored. When the pool ratio is 0, the rounding remainder goes to the
 * house so the pool stays at 0; otherwise it is added to the pool so the sum always equals
 * the base exactly.
 */
export function computeConsolation(
  sales: number,
  poolBefore: number,
  ratios: ConsolationRatios,
): ConsolationSplit {
  const base = Math.max(0, Math.floor(sales)) + Math.max(0, Math.floor(poolBefore));
  const pct = (value: number) => Math.max(0, Math.floor(value));
  const housePercentage = pct(ratios.housePercentage);
  const carryPercentage = pct(ratios.carryPercentage);
  const houseFloor = Math.floor((base * housePercentage) / 100);
  const lucky1 = Math.floor((base * pct(ratios.lucky1Percentage)) / 100);
  const lucky2 = Math.floor((base * pct(ratios.lucky2Percentage)) / 100);
  const lucky3 = Math.floor((base * pct(ratios.lucky3Percentage)) / 100);
  const carryFloor = Math.floor((base * carryPercentage) / 100);
  const remainder = Math.max(0, base - houseFloor - lucky1 - lucky2 - lucky3 - carryFloor);
  const houseAmount = carryPercentage === 0 ? houseFloor + remainder : houseFloor;
  const carryAmount = carryPercentage === 0 ? 0 : carryFloor + remainder;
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
