import { randomInt, randomUUID } from "node:crypto";
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { infoRules, roundDistributions, roundParticipants, rounds, settings, tickets, transactions, users } from "@/db/schema";
import {
  capacityFor,
  computeConsolation,
  computeDistribution,
  initialCapacity,
  projectedPrize,
  type ConsolationRatios,
  type DistributionRatios,
} from "./distribution";
import { ApiError } from "./errors";
import { logEvent } from "./logs";
import { broadcast } from "./realtime";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Executor = typeof db | Tx;
export type Round = typeof rounds.$inferSelect;

const ENGINE_LOCK_KEY = 20_250_125;
/** Per-round advisory lock namespace shared with the buy_boxes RPC. */
const ROUND_LOCK_NS = 982_451_653;

/** node-postgres returns a QueryResult while some drivers return the rows array directly. */
function resultRows<T>(raw: unknown): T[] {
  if (Array.isArray(raw)) return raw as T[];
  return ((raw as { rows?: T[] }).rows ?? []) as T[];
}

type EngineConfig = typeof settings.$inferSelect;
let settingsCache: { at: number; value: EngineConfig } | null = null;

/** Drops the short settings cache after an admin update so the next read sees the new row. */
export function invalidateSettingsCache() {
  settingsCache = null;
}

export async function getSettings(executor: Executor = db): Promise<EngineConfig> {
  if (executor === db && settingsCache && Date.now() - settingsCache.at < 1_000) {
    return settingsCache.value;
  }
  const [row] = await executor.select().from(settings).where(eq(settings.id, 1));
  if (row) {
    if (executor === db) settingsCache = { at: Date.now(), value: row };
    return row;
  }
  await executor.insert(settings).values({ id: 1 }).onConflictDoNothing();
  const [created] = await executor.select().from(settings).where(eq(settings.id, 1));
  if (executor === db) settingsCache = { at: Date.now(), value: created };
  return created;
}

export async function getLatestRound(executor: Executor = db): Promise<Round | null> {
  const [round] = await executor.select().from(rounds).orderBy(desc(rounds.id)).limit(1);
  return round ?? null;
}

/** Ordered, active announcement rules shown on the home page. */
export async function getActiveInfoRules(executor: Executor = db) {
  return executor
    .select({ id: infoRules.id, text: infoRules.text })
    .from(infoRules)
    .where(eq(infoRules.isActive, true))
    .orderBy(asc(infoRules.sortOrder), asc(infoRules.id));
}

/**
 * Distinct members who joined the round with "Oyuna Katıl". Purchases are only possible after
 * the minimum is reached, so joining happens without creating tickets or ledger entries.
 */
export async function countParticipants(roundId: number, executor: Executor = db) {
  const [row] = await executor
    .select({ count: sql<number>`count(distinct ${roundParticipants.userId})::int` })
    .from(roundParticipants)
    .where(eq(roundParticipants.roundId, roundId));
  return row?.count ?? 0;
}

export async function hasJoined(roundId: number, userId: number, executor: Executor = db) {
  const [row] = await executor
    .select({ id: roundParticipants.id })
    .from(roundParticipants)
    .where(and(eq(roundParticipants.roundId, roundId), eq(roundParticipants.userId, userId)))
    .limit(1);
  return !!row;
}

/**
 * Current table capacity of a round. Legacy rounds without a dynamic snapshot keep their stored
 * capacity; new rounds stay at 0 until the minimum joins, then grow by boxesPerParticipant per join.
 */
export function roundCapacityFor(
  round: Pick<Round, "capacity" | "boxesPerParticipant" | "minParticipants">,
  participants: number,
) {
  const stored = round.capacity ?? 0;
  if (round.boxesPerParticipant === null) return stored;
  return Math.max(
    stored,
    capacityFor(participants, {
      boxesPerParticipant: round.boxesPerParticipant,
      minParticipants: round.minParticipants,
    }),
  );
}

/** Full-hit ratios snapshotted on the round when it was opened, or null for legacy rounds. */
function algorithmRatios(round: Round): DistributionRatios | null {
  if (
    round.winnerPercentage === null ||
    round.housePercentage === null ||
    round.carryPercentage === null ||
    round.noWinnerHousePercentage === null ||
    round.noWinnerCarryPercentage === null
  ) {
    return null;
  }
  return {
    winnerPercentage: round.winnerPercentage,
    housePercentage: round.housePercentage,
    carryPercentage: round.carryPercentage,
    noWinnerHousePercentage: round.noWinnerHousePercentage,
    noWinnerCarryPercentage: round.noWinnerCarryPercentage,
  };
}

/** Consolation ratios snapshotted on the round; null on rounds opened before this feature. */
function consolationRatios(round: Round): ConsolationRatios | null {
  if (
    round.lucky1Percentage === null ||
    round.lucky2Percentage === null ||
    round.lucky3Percentage === null ||
    round.noWinnerHousePercentage === null ||
    round.noWinnerCarryPercentage === null
  ) {
    return null;
  }
  return {
    housePercentage: round.noWinnerHousePercentage,
    lucky1Percentage: round.lucky1Percentage,
    lucky2Percentage: round.lucky2Percentage,
    lucky3Percentage: round.lucky3Percentage,
    carryPercentage: round.noWinnerCarryPercentage,
  };
}

/** Cheap pre-check so the ticker does not open a transaction when nothing is due. */
async function hasWork(round: Round | null, config: EngineConfig, now: Date) {
  const running = config.roundsRunning && !config.maintenanceMode;
  if (!round) return running;
  if (round.status === "open") {
    const participants = await countParticipants(round.id);
    if (!round.purchaseOpenedAt) {
      // Joining phase waits without a deadline; once the minimum is reached an extra joining
      // window starts and this returns true again when it elapses.
      if (round.extraJoinEndsAt !== null) return now >= round.extraJoinEndsAt;
      return participants >= round.minParticipants;
    }
    if (now < round.selectionEndsAt) return false;
    // A raised minimum mid-round still cancels an under-subscribed round at the deadline.
    if (participants < round.minParticipants) return true;
    // No boxes selected: close the round without a draw as soon as selection ends.
    if ((round.soldCount ?? 0) <= 0) return true;
    return now >= round.drawAt;
  }
  if (round.status === "cancelled") return running;
  return running && now >= round.endsAt;
}

function needsNewRound(round: Round | null, config: EngineConfig, now: Date) {
  if (!config.roundsRunning || config.maintenanceMode) return false;
  if (!round) return true;
  if (round.status === "cancelled") return true;
  return now >= round.endsAt;
}

/**
 * Advances the round life cycle:
 *  joining -> (minimum reached) -> extra joining window -> auto box distribution ->
 *  selection window -> waiting -> draw/payout -> next round.
 * Called by the background ticker, state requests and the cron endpoint; safe to run concurrently.
 */
const SYNC_INTERVAL_MS = 400;
let lastSyncAttemptAt = 0;
type SyncResult = { round: Round | null; config: EngineConfig };
let lastSyncResult: { at: number; result: SyncResult } | null = null;

/**
 * Returns the latest round/config observed by the sync so `/api/state` does not have to re-read
 * them right after the engine has already queried both rows.
 */
export async function syncRounds(): Promise<SyncResult | null> {
  // Every polled /api/state request calls this; throttle per server instance so a crowd of
  // clients does not turn into hundreds of engine checks per second.
  const attemptAt = Date.now();
  if (attemptAt - lastSyncAttemptAt < SYNC_INTERVAL_MS) return lastSyncResult?.result ?? null;
  lastSyncAttemptAt = attemptAt;
  const [latest, config] = await Promise.all([getLatestRound(), getSettings()]);
  if (!(await hasWork(latest, config, new Date()))) {
    const result: SyncResult = { round: latest, config };
    lastSyncResult = { at: attemptAt, result };
    return result;
  }

  let changed = false;
  let result: SyncResult = { round: latest, config };
  await db.transaction(async (tx) => {
    // Non-blocking lock: if another request/ticker is already syncing, skip instead of
    // queueing. Blocking here held pool connections and caused "timeout exceeded when
    // trying to connect" bursts under concurrent state polls.
    const raw: unknown = await tx.execute(sql`select pg_try_advisory_xact_lock(${ENGINE_LOCK_KEY}) as locked`);
    const rows = (raw as { rows?: { locked?: boolean }[] }).rows ?? [];
    if (rows[0]?.locked !== true) return;
    // Same per-round advisory lock as the buy/distribute RPCs; taken before any round row
    // lock so the engine and purchases can never deadlock each other.
    const [probe] = await tx.select({ id: rounds.id }).from(rounds).orderBy(desc(rounds.id)).limit(1);
    if (probe) await tx.execute(sql`select pg_advisory_xact_lock(${ROUND_LOCK_NS}, ${probe.id})`);
    const [current = null] = await tx
      .select()
      .from(rounds)
      .orderBy(desc(rounds.id))
      .limit(1)
      .for("update");
    const time = new Date();
    const liveConfig = await getSettings(tx);
    let active = current;

    if (active && active.status === "open") {
      const participants = await countParticipants(active.id, tx);
      if (participants >= active.minParticipants) {
        if (!active.purchaseOpenedAt) {
          if (active.extraJoinEndsAt === null) {
            const extraJoinMs = active.extraJoinMs ?? liveConfig.extraJoinMs;
            const extraJoinEndsAt = new Date(time.getTime() + extraJoinMs);
            const [marked] = await tx
              .update(rounds)
              .set({ extraJoinEndsAt })
              .where(
                and(
                  eq(rounds.id, active.id),
                  eq(rounds.status, "open"),
                  isNull(rounds.purchaseOpenedAt),
                  isNull(rounds.extraJoinEndsAt),
                ),
              )
              .returning();
            if (marked) {
              active = marked;
              changed = true;
              await logEvent(
                {
                  actorRole: "system",
                  category: "game",
                  action: "extra_join_started",
                  description: `El #${marked.id}: ${marked.minParticipants} katılımcıya ulaşıldı. Ek katılım süresi ${Math.round(extraJoinMs / 1000)} sn başladı; bu sürede yeni oyuncular katılabilir, kare seçimi kapalıdır.`,
                  meta: { roundId: marked.id, extraJoinEndsAt: extraJoinEndsAt.toISOString() },
                },
                tx,
              );
            } else {
              const [fresh] = await tx.select().from(rounds).where(eq(rounds.id, active.id));
              if (fresh) active = fresh;
            }
          } else if (time >= active.extraJoinEndsAt) {
            // Selection belongs to the players: no automatic box assignment or charge.
            // Extra joining ends and the free selection window opens directly.
            const opened = await openPurchase(tx, active, liveConfig, time);
            if (opened) {
              active = opened;
              changed = true;
            } else {
              const [fresh] = await tx.select().from(rounds).where(eq(rounds.id, active.id));
              if (fresh) active = fresh;
            }
          }
        } else if (time >= active.selectionEndsAt) {
          const [salesRow] = await tx
            .select({ count: sql<number>`count(*)::int` })
            .from(tickets)
            .where(eq(tickets.roundId, active.id));
          if ((salesRow?.count ?? 0) === 0) {
            // Nobody selected a box: no draw, no payout, no pool change; move straight to a new round.
            await cancelRound(tx, active, participants, time, "no_sales");
            active = { ...active, status: "cancelled", cancelledAt: time };
            changed = true;
          } else if (time >= active.drawAt) {
            const drawn = await drawRound(tx, active, time);
            if (drawn) {
              if (drawn.poolAfter != null) liveConfig.prizePool = drawn.poolAfter;
              active = { ...active, status: "drawn", drawnAt: time };
              changed = true;
            }
          }
        }
      } else if (active.purchaseOpenedAt && time >= active.selectionEndsAt) {
        // Only rounds whose purchases already opened can be cancelled (e.g. the minimum was raised
        // mid-round); the joining phase and the extra joining window never expire into a cancel.
        await cancelRound(tx, active, participants, time);
        active = { ...active, status: "cancelled", cancelledAt: time };
        changed = true;
      }
    }

    if (needsNewRound(active, liveConfig, time)) {
      // Keep a steady cadence when the previous round has only just ended.
      const carryOver = !!active && active.status === "drawn" && time.getTime() - active.endsAt.getTime() < 3_000;
      const start = carryOver && active ? active.endsAt.getTime() : time.getTime();
      const selectionMs = liveConfig.selectionMs;
      const waitMs = liveConfig.waitMs;
      const resultMs = liveConfig.resultMs;
      // Snapshot the settings so mid-round edits never alter a round already in progress.
      const poolBefore = liveConfig.prizePool;
      const [created] = await tx
        .insert(rounds)
        .values({
          startedAt: new Date(start),
          selectionEndsAt: new Date(start + selectionMs),
          drawAt: new Date(start + selectionMs + waitMs),
          endsAt: new Date(start + selectionMs + waitMs + resultMs),
          price: liveConfig.cellPrice,
          prize: projectedPrize(0, poolBefore, liveConfig.winnerPercentage),
          minParticipants: liveConfig.minParticipants,
          capacity: initialCapacity(),
          baseParticipantCount: liveConfig.baseParticipantCount,
          boxesPerParticipant: liveConfig.boxesPerParticipant,
          maxBoxesPerPlayer: liveConfig.maxBoxesPerPlayer,
          winnerPercentage: liveConfig.winnerPercentage,
          housePercentage: liveConfig.housePercentage,
          carryPercentage: liveConfig.carryPercentage,
          noWinnerHousePercentage: liveConfig.noWinnerHousePercentage,
          noWinnerCarryPercentage: liveConfig.noWinnerCarryPercentage,
          poolBefore,
          extraJoinMs: liveConfig.extraJoinMs,
          totalAutoBoxes: liveConfig.totalAutoBoxes,
          boxNumberingMethod: liveConfig.boxNumberingMethod,
          allowFreeBoxSelection: liveConfig.allowFreeBoxSelection,
          lucky1Percentage: liveConfig.lucky1Percentage,
          lucky2Percentage: liveConfig.lucky2Percentage,
          lucky3Percentage: liveConfig.lucky3Percentage,
          tieBreakMethod: liveConfig.tieBreakMethod,
          allowMultiPrize: liveConfig.allowMultiPrize,
          winnerShareMethod: liveConfig.winnerShareMethod,
        })
        .returning();
      if (created) active = created;
      changed = true;
    }
    result = { round: active, config: liveConfig };
  });

  lastSyncResult = { at: attemptAt, result };
  if (changed) await broadcast("game", "refresh", {});
  return result;
}

/**
 * Ends the joining phase and starts the free selection window in full. Boxes are not assigned
 * automatically; joined players pick them manually or with "Rastgele al". The conditional update
 * makes the transition (and its log entry) happen exactly once even when several requests race.
 */
async function openPurchase(tx: Tx, round: Round, config: EngineConfig, at: Date) {
  const selectionEndsAt = new Date(at.getTime() + config.selectionMs);
  const drawAt = new Date(selectionEndsAt.getTime() + config.waitMs);
  const endsAt = new Date(drawAt.getTime() + config.resultMs);
  const [opened] = await tx
    .update(rounds)
    .set({ purchaseOpenedAt: at, selectionEndsAt, drawAt, endsAt })
    .where(and(eq(rounds.id, round.id), eq(rounds.status, "open"), isNull(rounds.purchaseOpenedAt)))
    .returning();
  if (!opened) return null;

  await logEvent(
    {
      actorRole: "system",
      category: "game",
      action: "purchase_opened",
      description: `El #${opened.id}: katılım kapandı ve kare seçimi açıldı. Seçim süresi ${Math.round(config.selectionMs / 1000)} sn.`,
      meta: {
        roundId: opened.id,
        minParticipants: opened.minParticipants,
        selectionEndsAt: selectionEndsAt.toISOString(),
      },
    },
    tx,
  );
  return opened;
}

/**
 * Registers a member for the round ("Oyuna Katıl"). Free and idempotent: no ticket or ledger
 * row is created here. When the minimum is reached the extra joining countdown starts (new
 * players may still join); at its end the engine distributes automatic boxes and opens selection.
 */
export async function joinRound(userId: number, roundId: number) {
  const result = await db.transaction(async (tx) => {
    // No round-row lock: joins from different members run in parallel. The unique
    // (round, user) index keeps joining idempotent and the conditional update lets the
    // threshold transition happen exactly once.
    const [round] = await tx.select().from(rounds).where(eq(rounds.id, roundId));
    if (!round) throw new ApiError(404, "El bulunamadı.");
    const config = await getSettings(tx);
    if (config.maintenanceMode) {
      throw new ApiError(503, "Sistem bakım çalışmasında. Kısa süre sonra tekrar deneyin.");
    }
    const now = new Date();
    // Joining closes for good once the extra joining window ends and selection opens.
    const expired =
      round.purchaseOpenedAt !== null ||
      (round.extraJoinEndsAt !== null && now.getTime() >= round.extraJoinEndsAt.getTime());
    if (round.status !== "open" || expired) {
      throw new ApiError(409, "Katılım süresi doldu. Yeni eli bekleyin.");
    }

    const [user] = await tx.select().from(users).where(eq(users.id, userId));
    if (!user || user.status !== "active") throw new ApiError(403, "Hesabınız aktif değil.");
    if (user.role === "admin") throw new ApiError(403, "Yönetici hesapları oyuna katılamaz.");

    await tx.insert(roundParticipants).values({ roundId, userId }).onConflictDoNothing();

    let active = round;
    const participants = await countParticipants(roundId, tx);
    if (active.boxesPerParticipant !== null) {
      const capacity = roundCapacityFor(active, participants);
      if (capacity > (active.capacity ?? 0)) {
        await tx
          .update(rounds)
          .set({ capacity })
          .where(and(eq(rounds.id, roundId), sql`coalesce(${rounds.capacity}, 0) < ${capacity}`));
        active = { ...active, capacity };
      }
    }
    if (!active.purchaseOpenedAt && active.extraJoinEndsAt === null && participants >= active.minParticipants) {
      const extraJoinMs = active.extraJoinMs ?? config.extraJoinMs;
      const extraJoinEndsAt = new Date(now.getTime() + extraJoinMs);
      const [marked] = await tx
        .update(rounds)
        .set({ extraJoinEndsAt })
        .where(
          and(
            eq(rounds.id, roundId),
            eq(rounds.status, "open"),
            isNull(rounds.purchaseOpenedAt),
            isNull(rounds.extraJoinEndsAt),
          ),
        )
        .returning();
      if (marked) {
        active = marked;
        await logEvent(
          {
            actorRole: "system",
            category: "game",
            action: "extra_join_started",
            description: `El #${marked.id}: ${marked.minParticipants} katılımcıya ulaşıldı. Ek katılım süresi ${Math.round(extraJoinMs / 1000)} sn başladı; bu sürede yeni oyuncular katılabilir, kare seçimi kapalıdır.`,
            meta: { roundId: marked.id, extraJoinEndsAt: extraJoinEndsAt.toISOString() },
          },
          tx,
        );
      } else {
        // Another request started the extra joining window between our read and the update.
        const [fresh] = await tx.select().from(rounds).where(eq(rounds.id, roundId));
        if (fresh) active = fresh;
      }
    }
    return {
      roundId,
      joined: true,
      participants,
      capacity: active.capacity ?? 0,
      purchaseOpen: !!active.purchaseOpenedAt,
      extraJoinEndsAt: active.extraJoinEndsAt ? active.extraJoinEndsAt.getTime() : null,
      balance: user.balance,
    };
  });

  await broadcast("game", "refresh", { roundId });
  return result;
}

/**
 * Cancels an open round whose purchases were already opened but ended below the minimum number
 * of distinct participants (e.g. the minimum was raised mid-round) and refunds any purchased
 * squares in one batched refund row per member. The round row is locked and the status
 * transition is conditional, so a round can only ever be refunded once; the partial unique
 * index on refunds is a second guard.
 */
async function cancelRound(
  tx: Tx,
  round: Round,
  participants: number,
  at: Date,
  reason: "under_subscribed" | "no_sales" = "under_subscribed",
) {
  const [closed] = await tx
    .update(rounds)
    .set({ status: "cancelled", cancelledAt: at })
    .where(and(eq(rounds.id, round.id), eq(rounds.status, "open")))
    .returning({ id: rounds.id });
  if (!closed) return;

  const refunds = await tx
    .select({
      userId: tickets.userId,
      cells: sql<number>`coalesce(sum(cardinality(${tickets.cells})), 0)::int`,
      total: sql<number>`coalesce(sum(${tickets.price}), 0)::int`,
    })
    .from(tickets)
    .where(eq(tickets.roundId, round.id))
    .groupBy(tickets.userId);

  let refundedCredits = 0;
  for (const refund of refunds) {
    const [already] = await tx
      .select({ id: transactions.id })
      .from(transactions)
      .where(
        and(
          eq(transactions.roundId, round.id),
          eq(transactions.userId, refund.userId),
          eq(transactions.type, "refund"),
        ),
      )
      .limit(1);
    if (already) continue;

    const [member] = await tx.select().from(users).where(eq(users.id, refund.userId)).for("update");
    if (!member) continue;
    const balance = member.balance + refund.total;
    await tx.update(users).set({ balance }).where(eq(users.id, member.id));
    await tx.insert(transactions).values({
      userId: member.id,
      type: "refund",
      amount: refund.total,
      balanceAfter: balance,
      roundId: round.id,
      note: `El #${round.id} iptal iadesi (${refund.cells} kare)`,
    });
    refundedCredits += refund.total;
  }

  await logEvent(
    {
      actorRole: "system",
      category: "game",
      action: "round_cancelled",
      description:
        reason === "no_sales"
          ? `El #${round.id}: seçilen kare olmadığı için çekiliş yapılmadı; tur iptal edildi ve yeni el başlatıldı. Ödül havuzu değişmedi.`
          : refunds.length > 0
            ? `El #${round.id} iptal edildi: ${participants}/${round.minParticipants} katılımcı. ${refunds.length} üyeye toplam ${refundedCredits} kredi iade edildi.`
            : `El #${round.id} iptal edildi: ${participants}/${round.minParticipants} katılımcı. Satın alınan kare olmadığı için iade yapılmadı.`,
      meta: { roundId: round.id, participants, minParticipants: round.minParticipants, refundedCredits, reason },
    },
    tx,
  );
}

type PayoutPlace = "full" | "lucky1" | "lucky2" | "lucky3";
type PayoutLine = { userId: number; username: string; cell: number; place: PayoutPlace; amount: number };
type SelectedCellRow = { cell: number; userId: number; username: string };

/**
 * Draws one square uniformly from all 1..capacity squares (selected or not) with a
 * cryptographically secure RNG. If the drawn square has owner(s), the full-hit split applies
 * (multiple owners share by the snapshotted method). Otherwise the consolation split pays the
 * nearest selected squares (1st/2nd/3rd lucky) by the snapshotted ratios and tie-break method.
 * Balance credits, prize ledger rows, prize pool update and the immutable distribution history
 * all commit in the caller's transaction; the conditional status transition plus the unique
 * round_id index on round_distributions make a second payout for the same round impossible.
 */
async function drawRound(tx: Tx, round: Round, at: Date) {
  const participants = await countParticipants(round.id, tx);
  const capacity = Math.max(roundCapacityFor(round, participants), 1);
  const cell = randomInt(1, capacity + 1);

  const [salesRow] = await tx
    .select({ total: sql<number>`coalesce(sum(${tickets.price}), 0)::int` })
    .from(tickets)
    .where(eq(tickets.roundId, round.id));
  const sales = salesRow?.total ?? 0;

  // Owners of the drawn square (single-row cells array + legacy per-cell rows).
  const hitRows = await tx
    .select({ userId: tickets.userId, username: users.username, createdAt: tickets.createdAt })
    .from(tickets)
    .innerJoin(users, eq(users.id, tickets.userId))
    .where(
      and(
        eq(tickets.roundId, round.id),
        sql`(${cell} = any(${tickets.cells}) or ${tickets.cell} = ${cell})`,
      ),
    )
    .orderBy(asc(tickets.createdAt), asc(tickets.id));
  const owners = [...new Map(hitRows.map((row) => [row.userId, row])).values()];
  const fullHit = owners.length > 0;

  const ratios = algorithmRatios(round);
  const consolation = consolationRatios(round);
  let base = sales;
  let poolBefore = 0;
  let winnerPayout = 0;
  let houseAmount = 0;
  let carryAmount = 0;
  let poolAfter = 0;
  const payouts: PayoutLine[] = [];
  const luckyLines: PayoutLine[] = [];
  let outcome: "winner" | "consolation" | "no_winner" = "no_winner";

  if (!ratios) {
    // Legacy round (opened before the distribution algorithm): fixed prize, no pool carry.
    if (fullHit) {
      winnerPayout = round.prize;
      houseAmount = Math.max(0, sales - winnerPayout);
      outcome = "winner";
      const first = owners[0];
      if (winnerPayout > 0) {
        payouts.push({ userId: first.userId, username: first.username, cell, place: "full", amount: winnerPayout });
      }
    } else {
      houseAmount = sales;
      outcome = "no_winner";
    }
  } else {
    poolBefore = round.poolBefore ?? 0;
    base = sales + poolBefore;
    if (fullHit) {
      const split = computeDistribution(sales, poolBefore, true, ratios);
      winnerPayout = split.winnerPayout;
      houseAmount = split.houseAmount;
      carryAmount = split.carryAmount;
      poolAfter = split.poolAfter;
      outcome = "winner";
      const shareMethod = round.winnerShareMethod ?? "equal";
      if (shareMethod === "first") {
        const first = owners[0];
        if (winnerPayout > 0) {
          payouts.push({ userId: first.userId, username: first.username, cell, place: "full", amount: winnerPayout });
        }
      } else {
        const each = Math.floor(winnerPayout / owners.length);
        let remainder = winnerPayout - each * owners.length;
        for (const owner of owners) {
          const amount = each + (remainder > 0 ? 1 : 0);
          if (remainder > 0) remainder -= 1;
          if (amount > 0) {
            payouts.push({ userId: owner.userId, username: owner.username, cell, place: "full", amount });
          }
        }
      }
    } else if (consolation) {
      const split = computeConsolation(sales, poolBefore, consolation);
      houseAmount = split.houseAmount;
      const pools: [number, number, number] = [split.lucky1, split.lucky2, split.lucky3];

      const rawSelected: unknown = await tx.execute(sql`
        select distinct c.cell::int as cell, t.user_id::int as "userId", u.username as username
          from public.tickets t
          join public.users u on u.id = t.user_id
          cross join lateral unnest(case when cardinality(t.cells) > 0 then t.cells else array[t.cell] end) as c(cell)
         where t.round_id = ${round.id} and c.cell is not null
      `);
      const selected = resultRows<SelectedCellRow>(rawSelected).map((row) => ({
        cell: Number(row.cell),
        userId: Number(row.userId),
        username: String(row.username),
      }));

      const tieBreak = round.tieBreakMethod ?? "lower_first";
      const allowMulti = round.allowMultiPrize ?? true;
      const usedCells = new Set<number>();
      const usedUsers = new Set<number>();
      const places: PayoutPlace[] = ["lucky1", "lucky2", "lucky3"];
      const sorted = selected
        .map((row) => ({ ...row, distance: Math.abs(row.cell - cell) }))
        .sort(
          (a, b) =>
            a.distance - b.distance ||
            (tieBreak === "higher_first" ? b.cell - a.cell : a.cell - b.cell),
        );

      for (let index = 0; index < places.length; index++) {
        const place = places[index];
        const amount = pools[index];
        if (amount <= 0) continue;
        const eligible = sorted.filter((row) => !usedCells.has(row.cell) && (allowMulti || !usedUsers.has(row.userId)));
        if (eligible.length === 0) break;
        if (tieBreak === "share") {
          const best = eligible[0].distance;
          let tied = eligible.filter((row) => row.distance === best);
          if (!allowMulti) {
            const seenUsers = new Set<number>();
            tied = tied.filter((row) => {
              if (seenUsers.has(row.userId)) return false;
              seenUsers.add(row.userId);
              return true;
            });
          }
          const each = Math.floor(amount / tied.length);
          let remainder = amount - each * tied.length;
          for (const row of tied) {
            const share = each + (remainder > 0 ? 1 : 0);
            if (remainder > 0) remainder -= 1;
            usedCells.add(row.cell);
            usedUsers.add(row.userId);
            if (share > 0) {
              luckyLines.push({ userId: row.userId, username: row.username, cell: row.cell, place, amount: share });
            }
          }
        } else {
          const pick = eligible[0];
          usedCells.add(pick.cell);
          usedUsers.add(pick.userId);
          luckyLines.push({ userId: pick.userId, username: pick.username, cell: pick.cell, place, amount });
        }
      }
      payouts.push(...luckyLines);
      const luckyTotal = luckyLines.reduce((sum, line) => sum + line.amount, 0);
      const unclaimed = Math.max(0, base - houseAmount - luckyTotal);
      if (consolation.carryPercentage > 0) {
        carryAmount = unclaimed;
      } else {
        // Pool share is 0: rounding and unclaimed lucky shares stay in the house instead.
        carryAmount = 0;
        houseAmount += unclaimed;
      }
      poolAfter = carryAmount;
      outcome = luckyLines.length > 0 ? "consolation" : "no_winner";
    } else {
      // No consolation snapshot (round opened between migrations): existing no-winner split.
      const split = computeDistribution(sales, poolBefore, false, ratios);
      houseAmount = split.houseAmount;
      carryAmount = split.carryAmount;
      poolAfter = split.poolAfter;
      outcome = "no_winner";
    }
  }

  const primary = payouts[0] ?? null;
  const primaryWinnerId = primary?.userId ?? (fullHit ? owners[0].userId : null);
  const primaryWinnerName = primary?.username ?? (fullHit ? owners[0].username : null);
  const totalPlayerPayout = payouts.reduce((sum, line) => sum + line.amount, 0);
  // New algorithm: rounds.prize is the total paid out to players this round; legacy keeps its fixed value.
  const prizeValue = ratios ? totalPlayerPayout : round.prize;

  const [closed] = await tx
    .update(rounds)
    .set({
      status: "drawn",
      winningCell: cell,
      winnerUserId: primaryWinnerId,
      drawnAt: at,
      prize: prizeValue,
    })
    .where(and(eq(rounds.id, round.id), eq(rounds.status, "open")))
    .returning({ id: rounds.id });
  if (!closed) return null;

  const placeTotal = (place: PayoutPlace) =>
    payouts.filter((line) => line.place === place).reduce((sum, line) => sum + line.amount, 0);
  const firstPlace = (place: PayoutPlace) => payouts.find((line) => line.place === place) ?? null;

  await tx.insert(roundDistributions).values({
    roundId: round.id,
    basis: ratios ? "algorithm" : "legacy",
    outcome,
    sales,
    poolBefore,
    base,
    winnerUserId: fullHit ? (firstPlace("full")?.userId ?? owners[0]?.userId ?? null) : null,
    winnerCell: cell,
    winnerPercentage: ratios?.winnerPercentage ?? 0,
    housePercentage: ratios?.housePercentage ?? 0,
    carryPercentage: ratios?.carryPercentage ?? 0,
    noWinnerHousePercentage: consolation?.housePercentage ?? ratios?.noWinnerHousePercentage ?? 0,
    noWinnerCarryPercentage: consolation?.carryPercentage ?? ratios?.noWinnerCarryPercentage ?? 0,
    winnerPayout,
    houseAmount,
    carryAmount,
    poolAfter,
    lucky1Percentage: consolation?.lucky1Percentage ?? 0,
    lucky2Percentage: consolation?.lucky2Percentage ?? 0,
    lucky3Percentage: consolation?.lucky3Percentage ?? 0,
    lucky1UserId: firstPlace("lucky1")?.userId ?? null,
    lucky1Cell: firstPlace("lucky1")?.cell ?? null,
    lucky1Payout: placeTotal("lucky1"),
    lucky2UserId: firstPlace("lucky2")?.userId ?? null,
    lucky2Cell: firstPlace("lucky2")?.cell ?? null,
    lucky2Payout: placeTotal("lucky2"),
    lucky3UserId: firstPlace("lucky3")?.userId ?? null,
    lucky3Cell: firstPlace("lucky3")?.cell ?? null,
    lucky3Payout: placeTotal("lucky3"),
    payouts: payouts.map((line) => ({
      userId: line.userId,
      username: line.username,
      cell: line.cell,
      place: line.place,
      amount: line.amount,
    })),
  });

  // Prize credits: one balance update + one ledger row per player per round (batched).
  const byUser = new Map<number, { amount: number; cells: number[]; places: string[] }>();
  for (const line of payouts) {
    if (line.amount <= 0) continue;
    const entry = byUser.get(line.userId) ?? { amount: 0, cells: [], places: [] };
    entry.amount += line.amount;
    if (!entry.cells.includes(line.cell)) entry.cells.push(line.cell);
    const label =
      line.place === "full"
        ? "Tam isabet"
        : line.place === "lucky1"
          ? "1. talihli"
          : line.place === "lucky2"
            ? "2. talihli"
            : "3. talihli";
    if (!entry.places.includes(label)) entry.places.push(label);
    byUser.set(line.userId, entry);
  }
  for (const [userId, entry] of byUser) {
    const [credited] = await tx
      .update(users)
      .set({ balance: sql`${users.balance} + ${entry.amount}` })
      .where(eq(users.id, userId))
      .returning({ balance: users.balance, username: users.username });
    if (!credited) continue;
    await tx.insert(transactions).values({
      userId,
      type: "prize",
      amount: entry.amount,
      balanceAfter: credited.balance,
      roundId: round.id,
      cell: entry.cells[0] ?? cell,
      cells: entry.cells,
      note: `El #${round.id} ${entry.places.join(", ")} (kare ${entry.cells.join(",")})`,
    });
  }

  if (ratios) {
    await tx.update(settings).set({ prizePool: poolAfter }).where(eq(settings.id, 1));
  }

  const payoutNote =
    payouts.length > 0
      ? ` Ödemeler: ${payouts
          .map((line) => `${line.username} (${line.place === "full" ? "tam isabet" : line.place === "lucky1" ? "1. talihli" : line.place === "lucky2" ? "2. talihli" : "3. talihli"}) ${line.amount} kredi [kare ${line.cell}]`)
          .join(", ")}.`
      : "";
  const algorithmNote = ratios
    ? ` Taban ${base} kredi (satış ${sales} + önceki havuz ${poolBefore}) → oyuncular ${totalPlayerPayout}, kasa ${houseAmount}, ödül havuzu ${carryAmount} (yeni havuz ${poolAfter}).`
    : "";
  await logEvent(
    {
      actorRole: "system",
      category: "winner",
      action: "winner_determined",
      description: fullHit
        ? `El #${round.id}: çıkan kare ${cell}. Tam isabet: ${primaryWinnerName ?? "—"}.${payoutNote}${algorithmNote}`
        : luckyLines.length > 0
          ? `El #${round.id}: çıkan kare ${cell} seçilmemişti; teselli ödemeleri yapıldı.${payoutNote}${algorithmNote}`
          : `El #${round.id}: çıkan kare ${cell} satılmamıştı, kazanan yok.${algorithmNote}`,
      meta: {
        roundId: round.id,
        cell,
        capacity,
        winnerUserId: primaryWinnerId,
        prize: totalPlayerPayout,
        sales,
        poolBefore,
        base,
        houseAmount,
        carryAmount,
        poolAfter,
        basis: ratios ? "algorithm" : "legacy",
        outcome,
        ratios,
        payouts,
      },
    },
    tx,
  );
  return { poolAfter: ratios ? poolAfter : null };
}

export type Choice = { cell: number; requestId?: string } | { random: number; requestId?: string };
export type PurchaseResult = {
  roundId: number;
  cells: number[];
  balance: number;
  participants: number;
  ticketCells: number[];
  duplicate: boolean;
};

type BuyRpcResult = {
  ok?: boolean;
  status?: number;
  message?: string;
  duplicate?: boolean;
  cells?: number[];
  ticketCells?: number[];
  balance?: number;
  participants?: number;
};

/**
 * Buys squares through the atomic `buy_boxes` RPC: round/user checks, balance deduction,
 * ticket row update and the single ledger row run in one database function under a per-round
 * lock. `requestId` makes retries idempotent: a repeated request returns the previous result
 * without charging again.
 */
async function attemptPurchase(
  userId: number,
  roundId: number,
  choice: Choice,
  requestId: string,
): Promise<PurchaseResult> {
  const raw: unknown =
    "cell" in choice
      ? await db.execute(
          sql`select public.buy_boxes(${userId}::int, ${roundId}::int, array[${choice.cell}]::int[], null::int, ${requestId}::text) as result`,
        )
      : await db.execute(
          sql`select public.buy_boxes(${userId}::int, ${roundId}::int, null::int[], ${choice.random}::int, ${requestId}::text) as result`,
        );
  const result = resultRows<{ result?: BuyRpcResult }>(raw)[0]?.result;
  if (!result) throw new ApiError(500, "Kare satın alma işlemi yanıt vermedi.");
  if (!result.ok) throw new ApiError(result.status ?? 409, result.message ?? "Kare satın alınamadı.");
  const cells = (result.duplicate ? (result.ticketCells ?? []) : (result.cells ?? [])).map(Number);
  return {
    roundId,
    cells,
    ticketCells: (result.ticketCells ?? []).map(Number),
    balance: Number(result.balance ?? 0),
    participants: Number(result.participants ?? 0),
    duplicate: !!result.duplicate,
  };
}

export async function purchaseCells(userId: number, roundId: number, choice: Choice) {
  const requestId = (choice.requestId ?? "").trim().slice(0, 100) || randomUUID();
  const result = await attemptPurchase(userId, roundId, choice, requestId);
  if (!result.duplicate) await broadcast("game", "refresh", { roundId });
  return result;
}
