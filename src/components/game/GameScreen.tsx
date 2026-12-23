"use client";

import { Check, Grid3x3, Shuffle, UserRound, Users, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSession, useToast } from "@/components/providers";
import { FOCUS_LOGIN_EVENT } from "@/components/TopBar";
import { EmptyState, ErrorNote, Loading, Spinner } from "@/components/ui";
import { api } from "@/lib/client";
import {
  CELL_PRICE,
  DEFAULT_MIN_PARTICIPANTS,
  phaseAt,
  RANDOM_QUANTITIES,
  WINNER_ANIMATION_MS,
} from "@/lib/constants";
import { formatNumber } from "@/lib/format";
import { Board } from "./Board";
import { Countdown } from "./Countdown";
import { CroupierAssistant } from "./CroupierAssistant";
import { InfoPanel } from "./InfoPanel";
import { useGameState, useServerClock, type Celebration } from "./useGameState";
import { WinnerOverlay } from "./WinnerOverlay";

type Purchase = { roundId: number; cells: number[]; balance: number; participants: number; duplicate?: boolean };
type JoinResult = {
  roundId: number;
  joined: boolean;
  participants: number;
  purchaseOpen: boolean;
  extraJoinEndsAt: number | null;
  balance: number;
};

function newRequestId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

const NO_CELLS: ReadonlySet<number> = new Set();

function Legend() {
  const items = [
    ["Boş", "border-[#5c4a1c] bg-[#0b0b0b]"],
    ["Dolu", "border-[#8a6e23] bg-[#2e240a]"],
    ["Sizin", "border-[#f7e08c] bg-gold"],
    ["Kazanan", "border-[#ff847c] bg-alert"],
  ];
  return (
    <ul className="flex flex-wrap items-center gap-3 text-xs font-semibold text-ink/75">
      {items.map(([label, style]) => (
        <li key={label} className="flex items-center gap-1.5">
          <span className={`h-3 w-3 rounded-[3px] border ${style}`} aria-hidden />
          {label}
        </li>
      ))}
    </ul>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-lg border border-line/70 bg-black px-2 py-1.5 sm:px-3 sm:py-2">
      <div className="eyebrow !text-[9px] !tracking-wide sm:!text-[10px] sm:!tracking-[0.12em]">{label}</div>
      <div className="text-base font-black text-gold tabular-nums sm:text-xl">
        {value}
        {sub && <span className="ml-1 hidden text-xs font-bold text-ink/55 sm:inline">{sub}</span>}
      </div>
    </div>
  );
}

export function GameScreen() {
  const { me, setMe } = useSession();
  const toast = useToast();
  const [celebration, setCelebration] = useState<{ result: Celebration; duration: number } | null>(null);
  const [pending, setPending] = useState<ReadonlySet<number>>(NO_CELLS);
  const [quantity, setQuantity] = useState<number>(1);
  const [randomBusy, setRandomBusy] = useState(false);
  const [joinBusy, setJoinBusy] = useState(false);
  const [fullView, setFullView] = useState(false);

  const onDrawn = useCallback((result: Celebration, remaining: number) => {
    if (remaining > 1_200) {
      setCelebration({ result, duration: Math.min(WINNER_ANIMATION_MS, remaining) });
    }
  }, []);
  const closeCelebration = useCallback(() => setCelebration(null), []);
  const { snapshot, owners, offline, serverNow, refresh, markOwned } = useGameState(onDrawn);

  const round = snapshot?.round ?? null;
  const running = snapshot?.running ?? true;
  const price = round?.price ?? CELL_PRICE;
  const prize = round?.prize ?? 0;
  const capacity = round?.capacity ?? 0;
  const now = useServerClock(serverNow);
  const maintenance = snapshot?.maintenance ?? { active: false, message: "" };
  const assistant = snapshot?.assistant ?? { voice: true, hidden: false };
  const selectionOpen = !!round && round.status === "open" && !maintenance.active && phaseAt(now, round) === "selection";
  const purchaseOpen = round?.purchaseOpen ?? false;
  const joined = round?.joined ?? false;
  const extraJoinLeft =
    round && !purchaseOpen && round.extraJoinEndsAt && round.extraJoinEndsAt > now
      ? Math.max(1, Math.ceil((round.extraJoinEndsAt - now) / 1000))
      : null;
  const extraJoinEnded = !!round?.extraJoinEndsAt && !purchaseOpen && (round.extraJoinEndsAt ?? 0) <= now;
  const canSelect = selectionOpen && purchaseOpen && joined;
  const winningCell = round?.status === "drawn" ? round.winningCell : null;
  const myName = me?.username ?? null;
  const participantCount = new Set(owners.values()).size;
  const participants = round?.participants ?? participantCount;
  const minParticipants = round?.minParticipants ?? DEFAULT_MIN_PARTICIPANTS;
  const remainingNeeded = Math.max(0, minParticipants - participants);
  const lastCancelled = snapshot?.lastCancelled ?? null;
  const cancelledRecently = !!lastCancelled && now - lastCancelled.at < 15_000;

  const myCells = useMemo(
    () =>
      [...owners]
        .filter(([, name]) => name === myName)
        .map(([cell]) => cell)
        .sort((a, b) => a - b),
    [owners, myName],
  );

  /** Explains why buying is not possible; returns true when it is. */
  function canBuy(count: number) {
    if (!me) {
      setFullView(false);
      toast.info("Kare almak için giriş yapın veya üye olun.");
      window.dispatchEvent(new Event(FOCUS_LOGIN_EVENT));
    } else if (me.role === "admin") {
      toast.error("Yönetici hesapları oyuna katılamaz.");
    } else if (maintenance.active) {
      toast.error(maintenance.message || "Sistem bakım çalışmasında. Kısa süre sonra tekrar deneyin.");
    } else if (!round || !selectionOpen) {
      toast.info("Satış şu anda kapalı. Yeni eli bekleyin.");
    } else if (!purchaseOpen) {
      toast.info(
        extraJoinLeft !== null
          ? `Ek katılım süresi devam ediyor (${extraJoinLeft} sn). Kare seçimi süre bitince açılacak.`
          : extraJoinEnded
            ? "Ek katılım süresi doldu. Otomatik kutular dağıtılıp kare seçimi açılıyor."
            : `Satın alma henüz açılmadı. En az ${minParticipants} katılımcıya ulaşılması gerekiyor (${participants}/${minParticipants}).`,
      );
    } else if (!joined) {
      toast.info("Kare seçebilmek için önce 'Oyuna Katıl' butonuna basın.");
    } else if (round && round.allowFreeBoxSelection === false) {
      toast.info("Bu elde boşta kutu seçimi kapalıdır; otomatik kutularınız tanımlandı.");
    } else if (round && round.maxBoxesPerPlayer !== null && myCells.length + count > round.maxBoxesPerPlayer) {
      toast.error(`Bu elde en fazla ${formatNumber(round.maxBoxesPerPlayer)} kare alabilirsiniz (mevcut: ${myCells.length}).`);
    } else if (me.balance < count * price) {
      toast.error("Yetersiz bakiye. Profil menünüzden Ödeme Bildir ile kredi yükleyebilirsiniz.");
    } else {
      return true;
    }
    return false;
  }

  /** Explains why joining is not possible; returns true when it is. */
  function canJoin() {
    if (!me) {
      setFullView(false);
      toast.info("Oyuna katılmak için giriş yapın veya üye olun.");
      window.dispatchEvent(new Event(FOCUS_LOGIN_EVENT));
    } else if (me.role === "admin") {
      toast.error("Yönetici hesapları oyuna katılamaz.");
    } else if (maintenance.active) {
      toast.error(maintenance.message || "Sistem bakım çalışmasında. Kısa süre sonra tekrar deneyin.");
    } else if (!round || round.status !== "open" || phaseAt(now, round) !== "selection") {
      toast.info("Katılım kapandı. Yeni eli bekleyin.");
    } else if (round.purchaseOpen) {
      toast.info("Katılım kapandı; kare seçimi devam ediyor.");
    } else if (round.extraJoinEndsAt && round.extraJoinEndsAt <= now) {
      toast.info("Ek katılım süresi doldu. Kare seçimi birazdan açılacak.");
    } else {
      return true;
    }
    return false;
  }

  async function joinGame() {
    if (joined || joinBusy || !canJoin() || !round) return;
    setJoinBusy(true);
    try {
      const result = await api<JoinResult>("/api/game/join", { roundId: round.id });
      if (me) setMe({ ...me, balance: result.balance });
      const left = result.extraJoinEndsAt ? Math.max(0, Math.ceil((result.extraJoinEndsAt - Date.now()) / 1000)) : null;
      toast.success(
        result.purchaseOpen
          ? "Oyuna katıldınız! Katılım kapandı, kare seçimi açık."
          : left !== null
            ? `Oyuna katıldınız (${result.participants}/${minParticipants}). Ek katılım süresi başladı: ${left} sn sonra otomatik kutular dağıtılıp seçim açılacak.`
            : `Oyuna katıldınız (${result.participants}/${minParticipants}). Katılımcı şartı sağlanınca satın alma açılacak.`,
      );
      refresh();
    } catch (error) {
      toast.error((error as Error).message);
      refresh();
    } finally {
      setJoinBusy(false);
    }
  }

  function applyPurchase(purchase: Purchase) {
    if (!me) return;
    markOwned(purchase.roundId, purchase.cells, me.username, purchase.participants);
    setMe({ ...me, balance: purchase.balance });
  }

  async function pickCell(cell: number) {
    const owner = owners.get(cell);
    if (owner) {
      if (owner !== myName) toast.error(`Kare ${cell} dolu! ${owner} tarafından alındı.`);
      return;
    }
    if (pending.has(cell) || !canBuy(1) || !round) return;

    setPending((set) => new Set(set).add(cell));
    try {
      applyPurchase(await api<Purchase>("/api/game/buy", { roundId: round.id, cell, requestId: newRequestId() }));
      toast.success(`Kare ${cell} sizin!`);
    } catch (error) {
      const status = (error as { status?: number }).status;
      const message = (error as Error).message ?? "";
      if (status === 409 && /dolu/i.test(message)) {
        toast.error(`Kare ${cell} dolu! Başka bir oyuncu tarafından alındı.`);
      } else {
        toast.error(message);
      }
      refresh();
    } finally {
      setPending((set) => {
        const next = new Set(set);
        next.delete(cell);
        return next;
      });
    }
  }

  async function buyRandom() {
    if (!canBuy(quantity) || !round) return;
    setRandomBusy(true);
    try {
      const purchase = await api<Purchase>("/api/game/buy", {
        roundId: round.id,
        random: quantity,
        requestId: newRequestId(),
      });
      applyPurchase(purchase);
      toast.success(
        purchase.cells.length === 1
          ? `Rastgele kare ${purchase.cells[0]} sizin!`
          : `${purchase.cells.length} kare alındı: ${purchase.cells.join(", ")}`,
      );
    } catch (error) {
      toast.error((error as Error).message);
      refresh();
    } finally {
      setRandomBusy(false);
    }
  }

  // The board is memoised, so it gets a callback whose identity never changes.
  const pickRef = useRef(pickCell);
  useEffect(() => {
    pickRef.current = pickCell;
  });
  const onPick = useCallback((cell: number) => void pickRef.current(cell), []);

  useEffect(() => {
    if (!fullView) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setFullView(false);
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [fullView]);

  const randomControls = (compact: boolean) => (
    <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
      <div className="flex shrink-0 overflow-hidden rounded-md border border-line" role="group" aria-label="Rastgele kare adedi">
        {RANDOM_QUANTITIES.map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={quantity === n}
            onClick={() => setQuantity(n)}
            className={`${compact ? "h-8 w-8 text-xs" : "h-10 w-8 text-sm sm:w-10"} font-extrabold ${
              quantity === n ? "bg-gold text-black" : "text-ink hover:bg-gold/10"
            }`}
          >
            {n}
          </button>
        ))}
      </div>
      <button
        type="button"
        className={`btn btn-gold flex-1 max-sm:!gap-1 max-sm:!px-2 max-sm:!text-[13px] sm:flex-none ${compact ? "btn-sm" : "!h-10"}`}
        onClick={buyRandom}
        disabled={randomBusy || (!!me && (!canSelect || round?.allowFreeBoxSelection === false))}
      >
        {randomBusy ? <Spinner size={15} /> : <Shuffle size={15} />}
        Rastgele al
        <span className="font-semibold opacity-70">· {quantity * price} kredi</span>
      </button>
    </div>
  );

  const joinButton = (compact: boolean) => (
    <button
      type="button"
      className={`btn btn-gold ${compact ? "btn-sm" : "!h-10 !px-4 !text-sm"}`}
      onClick={joinGame}
      disabled={joinBusy}
    >
      {joinBusy ? <Spinner size={compact ? 14 : 16} /> : <UserRound size={compact ? 14 : 16} />}
      Oyuna Katıl
    </button>
  );

  const boardProps = {
    capacity,
    owners,
    myName,
    pending,
    winningCell,
    locked: !selectionOpen || !purchaseOpen || (!!me && !joined) || round?.allowFreeBoxSelection === false,
    onPick,
  };

  return (
    <main className="mx-auto max-w-[1600px] px-3 py-4 md:px-5">
      <h1 className="sr-only">WoltTombala oyun ekranı</h1>
      {offline && (
        <div className="mb-3 overflow-hidden rounded-lg">
          <ErrorNote message="Sunucu bağlantısı kesildi, yeniden deneniyor…" onRetry={refresh} />
        </div>
      )}
      {!assistant.hidden && (
        <CroupierAssistant
          ready={!!snapshot}
          round={round}
          now={now}
          owners={owners}
          myName={myName}
          myCellCount={myCells.length}
          prize={prize}
          price={price}
          participants={participants}
          minParticipants={minParticipants}
          running={running}
          maintenance={maintenance}
          lastCancelled={lastCancelled}
          user={me}
          joinBusy={joinBusy}
          selectionOpen={selectionOpen}
          canSelect={canSelect}
          voiceAllowed={assistant.voice}
          onJoin={joinGame}
          onOpenBoard={() => setFullView(true)}
          onFocusBoard={() =>
            document.getElementById("oyun-tablosu")?.scrollIntoView({ behavior: "smooth", block: "start" })
          }
        />
      )}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-4">
          <section className="panel p-4" aria-label="El durumu">
            <div className="flex flex-col gap-4 md:flex-row md:items-center md:gap-6">
              <Countdown round={round} running={running} serverNow={serverNow} />
              <div className="grid flex-1 grid-cols-4 gap-1.5 sm:gap-2 md:grid-cols-2 xl:grid-cols-4">
                <Stat label="El No" value={round ? `#${round.id}` : "—"} />
                <Stat label="Katılımcı" value={`${participants} / ${minParticipants}`} />
                <Stat label="Satılan" value={formatNumber(round?.soldCount ?? 0)} sub={`/ ${formatNumber(capacity)}`} />
                <Stat label="Karelerim" value={formatNumber(myCells.length)} sub={`${formatNumber(myCells.length * price)} kredi`} />
                <Stat label="Ödül" value={formatNumber(prize)} sub="kredi" />
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 md:mt-4 md:gap-3">
              {randomControls(false)}
              <button type="button" className="btn btn-outline !h-10 w-full sm:w-auto" onClick={() => setFullView(true)} disabled={!snapshot || capacity <= 0}>
                <Grid3x3 size={16} /> Tüm tabloyu göster
              </button>
            </div>
          </section>

          <section className="panel p-4" aria-label="Katılımcı sayacı">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <div className="flex items-center gap-2">
                <Users size={20} className="text-gold" aria-hidden />
                <div>
                  <div className="eyebrow">Oyuna Katılan Katılımcılar</div>
                  <div className="text-[11px] text-ink/55">Oyuna Katıl diyen farklı üye sayısı</div>
                </div>
              </div>
              <div className="text-2xl font-black tracking-wide text-gold tabular-nums sm:text-3xl" aria-live="polite">
                {participants} / {minParticipants} KATILIMCI
              </div>
            </div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-line/50" title="Katılımcı ilerlemesi">
              <div
                className={`h-full transition-[width] duration-300 ${remainingNeeded === 0 ? "bg-gold" : "bg-[#8a6e23]"}`}
                style={{ width: `${Math.min(100, (participants / Math.max(1, minParticipants)) * 100)}%` }}
              />
            </div>
            <p className={`mt-2 text-sm font-semibold ${remainingNeeded === 0 ? "text-gold" : "text-ink/75"}`}>
              {!round
                ? "Yeni el açıldığında katılımcı sayısı burada görünecek."
                : remainingNeeded > 0
                  ? `Oyunun başlaması için ${remainingNeeded} katılımcı daha gerekli. Satın alma, katılımcı şartı sağlanınca açılır.`
                  : purchaseOpen
                    ? round.autoBoxesDistributed
                      ? round.allowFreeBoxSelection === false
                        ? "Otomatik kutular dağıtıldı! Bu elde boşta kutu seçimi kapalıdır."
                        : "Otomatik kutular dağıtıldı! Kare seçimi açık; kalan boş kareleri seçebilirsiniz."
                      : "Satın alma işlemi açılmıştır! Artık kare seçebilirsiniz."
                    : extraJoinLeft !== null
                      ? `Katılımcı şartı sağlandı! Ek katılım süresi: ${extraJoinLeft} sn. Bu sürede yeni oyuncular katılabilir; kare seçimi süre bitince açılacak.`
                      : extraJoinEnded
                        ? "Ek katılım süresi doldu; otomatik kutular dağıtılıyor ve seçim açılıyor…"
                        : "Katılım açık; yeterli katılımcıya ulaşılınca ek katılım süresi başlar."}
            </p>
            <p className="mt-1 text-[11px] text-ink/55">
              Tablo kapasitesi:{" "}
              <strong className="text-ink/75 tabular-nums">{formatNumber(capacity)} kare</strong>
              {round?.maxBoxesPerPlayer !== null && round?.maxBoxesPerPlayer !== undefined
                ? ` · Oyuncu başına en fazla ${formatNumber(round.maxBoxesPerPlayer)} kare`
                : ""}
              {" · "}Katılımcı sayısı arttıkça tablo otomatik büyür.
            </p>
            {round?.status === "open" && selectionOpen && (joined || !purchaseOpen) && (
              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
                {joined ? (
                  <span className="inline-flex h-10 items-center gap-1.5 rounded-md border border-gold/50 bg-gold/10 px-3 text-sm font-extrabold text-gold">
                    <Check size={16} aria-hidden />
                    {purchaseOpen
                      ? round.allowFreeBoxSelection === false
                        ? "Katıldınız — otomatik kutular tanımlandı"
                        : "Katıldınız — kare seçebilirsiniz"
                      : extraJoinLeft !== null
                        ? `Katıldınız — ek katılım süresi (${extraJoinLeft} sn)`
                        : extraJoinEnded
                          ? "Katıldınız — otomatik kutular dağıtılıyor"
                          : "Katıldınız — katılımcı şartı bekleniyor"}
                  </span>
                ) : (
                  joinButton(false)
                )}
                {!joined && (
                  <span className="text-xs text-ink/60">Katılım ücretsizdir; kredi yalnızca kare satın alınca düşer.</span>
                )}
              </div>
            )}
          </section>

          {maintenance.active && (
            <div role="alert" className="rounded-lg border border-alert/70 bg-alert/15 px-3 py-2 text-sm font-semibold text-[#ffb3ae]">
              Bakım modu: {maintenance.message || "Sistem bakım çalışmasında. Kısa süre sonra tekrar deneyin."}
            </div>
          )}
          {cancelledRecently && lastCancelled && (
            <div role="status" className="rounded-lg border border-gold/50 bg-gold/10 px-3 py-2 text-sm font-semibold text-gold">
              El #{lastCancelled.roundId} yeterli katılımcıya ({lastCancelled.minParticipants}) ulaşamadığı için iptal edildi.
            </div>
          )}

          <section id="oyun-tablosu" className="panel scroll-mt-20 overflow-hidden" aria-label="Oyun tablosu">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
              <h2 className="text-sm font-extrabold text-gold">
                Oyun Tablosu <span className="font-semibold text-ink/55">· {formatNumber(capacity)} kare · kare {price} kredi</span>
              </h2>
              <Legend />
            </div>
            {snapshot && !running && (
              <p className="border-b border-line bg-gold/10 px-3 py-2 text-sm font-semibold text-gold">
                Turlar yönetici tarafından durduruldu.
                {round && " Devam eden el tamamlandıktan sonra yeni el açılmaz."}
              </p>
            )}
            {round?.status === "open" && selectionOpen && !purchaseOpen && (
              <p className="border-b border-line bg-gold/10 px-3 py-2 text-sm font-semibold text-gold">
                {extraJoinEnded
                  ? "Ek katılım süresi doldu. Otomatik kutular dağıtılıyor; kare seçimi birazdan açılacak."
                  : extraJoinLeft !== null
                    ? `Ek katılım süresi: ${extraJoinLeft} sn. Yeni oyuncular hâlâ katılabilir; bu sürede kare seçimi kapalıdır. Süre bitince otomatik kutular dağıtılır ve kare seçimi açılır.`
                    : `Katılım aşaması: Satın alma henüz açılmadı. Oyuna Katıl ile katılın; en az ${minParticipants} katılımcıya ulaşıldığında ek katılım süresi başlar, süre bitince otomatik kutular dağıtılır ve kare seçimi açılır. Katılım için süre sınırı yoktur.`}
              </p>
            )}
            {round?.status === "open" && selectionOpen && purchaseOpen && (
              <p className="border-b border-line bg-gold/10 px-3 py-2 text-sm font-semibold text-gold">
                {joined
                  ? round.autoBoxesDistributed
                    ? round.allowFreeBoxSelection === false
                      ? "Otomatik kutular dağıtıldı — bu elde boşta kutu seçimi kapalıdır."
                      : "Otomatik kutular dağıtıldı — kalan boş kareleri seçebilirsiniz."
                    : "Satın alma işlemi açılmıştır — artık kare seçebilirsiniz."
                  : "Satın alma işlemi açılmıştır! Kare seçebilmek için önce Oyuna Katıl butonuna basın."}
              </p>
            )}
            {!snapshot ? (
              <Loading label="Oyun tablosu yükleniyor…" />
            ) : !round ? (
              <EmptyState title="Henüz el açılmadı" text="Turlar başlatıldığında oyun tablosu burada görünecek." />
            ) : capacity <= 0 ? (
              <EmptyState
                title="Kutular henüz oluşturulmadı"
                text={`Minimum ${formatNumber(minParticipants)} katılımcıya ulaşılınca kutular katılımcı sayısına göre oluşturulacak.`}
              />
            ) : (
              <Board mode="zoom" {...boardProps} />
            )}
          </section>
        </div>

        <aside>
          <InfoPanel
            infoUrl={snapshot?.infoUrl ?? ""}
            rules={snapshot?.rules ?? []}
            myCells={myCells}
            winners={snapshot?.winners ?? []}
            loggedIn={!!me}
          />
        </aside>
      </div>

      {fullView && capacity > 0 && (
        <div role="dialog" aria-label="Tüm tablo" className="fixed inset-0 z-[55] flex flex-col gap-2 bg-black p-2 md:p-3">
          <div className="flex flex-wrap items-center gap-2 md:gap-4">
            <span className="font-display font-bold text-gold">
              <span className="max-sm:hidden">Tüm Tablo · </span>
              {round ? `El #${round.id}` : "Oyun"}
            </span>
            <Countdown compact round={round} running={running} serverNow={serverNow} />
            {/* Top right on phones, end of the toolbar on wider screens */}
            <button type="button" className="btn btn-outline btn-sm ml-auto md:order-last" onClick={() => setFullView(false)}>
              <X size={14} /> Kapat
            </button>
            <Legend />
            {round?.status === "open" && selectionOpen && !joined && !purchaseOpen && joinButton(true)}
            {round?.status === "open" && selectionOpen && joined && (
              <span className="text-xs font-extrabold text-gold">Katıldınız</span>
            )}
            {randomControls(true)}
          </div>
          <div className="min-h-0 flex-1">
            <Board mode="fit" {...boardProps} />
          </div>
        </div>
      )}

      {celebration && (
        <WinnerOverlay
          key={celebration.result.roundId}
          result={celebration.result}
          duration={celebration.duration}
          isMe={celebration.result.winner === myName}
          onClose={closeCelebration}
        />
      )}
    </main>
  );
}
