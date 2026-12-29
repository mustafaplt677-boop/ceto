"use client";

import {
  BarChart3,
  Check,
  Clock3,
  Crown,
  Gift,
  Grid3x3,
  HelpCircle,
  Home,
  Megaphone,
  Minus,
  Play,
  Plus,
  Shuffle,
  Ticket,
  Trophy,
  UserPlus,
  UserRound,
  Users,
  X,
  Zap,
} from "lucide-react";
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
import { formatDateTime, formatNumber, maskUsername } from "@/lib/format";
import { Board } from "./Board";
import { ChatPanel } from "./ChatPanel";
import { Countdown } from "./Countdown";
import { CroupierAssistant } from "./CroupierAssistant";
import { InfoPanel } from "./InfoPanel";
import { InfoTicker } from "./InfoTicker";
import { TombolaArt } from "./TombolaArt";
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
type LivePlayer = { name: string; cells: number; won: boolean; me: boolean };

const NO_CELLS: ReadonlySet<number> = new Set();

const HOME_MENU = [
  { href: "#top", label: "Ana Sayfa", icon: Home, active: true },
  { href: "#oyun-tablosu", label: "Turnuvalar", icon: Trophy, active: false },
  { href: "#odul-havuzu", label: "Ödüller", icon: Gift, active: false },
  { href: "#son-kazananlar", label: "Sıralama", icon: BarChart3, active: false },
  { href: "#bilgilendirme", label: "SSS", icon: HelpCircle, active: false },
] as const;

const AVATAR_COLORS = ["#ff7a59", "#5b8cff", "#a45bff", "#27c7a2", "#ffb020", "#ef5da8", "#3bc9ff", "#6d7dff"];

function avatarColor(name: string) {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

function initialsOf(name: string) {
  const chars = Array.from(name.trim());
  return chars.slice(0, 2).join("").toLocaleUpperCase("tr-TR") || "?";
}

function dateTimeLines(ms: number | null | undefined): [string, string] {
  if (!ms) return ["—", ""];
  const [date, time] = formatDateTime(ms).split(" ");
  return [date ?? "—", time ?? ""];
}

function newRequestId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function Legend() {
  const items = [
    ["Boş", "free"],
    ["Dolu", "sold"],
    ["Sizin", "mine"],
    ["Kazanan", "win"],
  ];
  return (
    <ul className="home-legend" aria-label="Kare durumları">
      {items.map(([label, tone]) => (
        <li key={tone}>
          <span className={`home-legend-swatch ${tone}`} aria-hidden />
          {label}
        </li>
      ))}
    </ul>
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
  const qtyIndex = RANDOM_QUANTITIES.indexOf(quantity as (typeof RANDOM_QUANTITIES)[number]);
  const [startDate, startTime] = dateTimeLines(round?.startedAt);
  const [endDate, endTime] = dateTimeLines(round?.endsAt);

  const myCells = useMemo(
    () =>
      [...owners]
        .filter(([, name]) => name === myName)
        .map(([cell]) => cell)
        .sort((a, b) => a - b),
    [owners, myName],
  );

  const livePlayers = useMemo<LivePlayer[]>(() => {
    const counts = new Map<string, number>();
    for (const name of owners.values()) counts.set(name, (counts.get(name) ?? 0) + 1);
    const winnerName = round?.status === "drawn" && round.winningCell ? (owners.get(round.winningCell) ?? null) : null;
    return [...counts.entries()]
      .map(([name, cells]) => ({ name, cells, won: name === winnerName, me: name === myName }))
      .sort(
        (a, b) =>
          Number(b.won) - Number(a.won) ||
          Number(b.me) - Number(a.me) ||
          b.cells - a.cells ||
          a.name.localeCompare(b.name, "tr"),
      )
      .slice(0, 14);
  }, [owners, round?.status, round?.winningCell, myName]);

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
            ? "Ek katılım süresi doldu. Kare seçimi açılıyor."
            : `Satın alma henüz açılmadı. En az ${minParticipants} katılımcıya ulaşılması gerekiyor (${participants}/${minParticipants}).`,
      );
    } else if (!joined) {
      toast.info("Kare seçebilmek için önce 'Oyuna Katıl' butonuna basın.");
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
            ? `Oyuna katıldınız (${result.participants}/${minParticipants}). Ek katılım süresi başladı: ${left} sn sonra kare seçimi açılacak.`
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

  function stepQuantity(delta: -1 | 1) {
    const next = Math.min(RANDOM_QUANTITIES.length - 1, Math.max(0, (qtyIndex < 0 ? 0 : qtyIndex) + delta));
    setQuantity(RANDOM_QUANTITIES[next]);
  }

  async function copyInvite() {
    const link = typeof window !== "undefined" ? window.location.origin : "";
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(link);
        toast.success("Davet bağlantısı kopyalandı. Arkadaşlarınla paylaş!");
      } else {
        toast.info(`Davet bağlantısı: ${link}`);
      }
    } catch {
      toast.info(`Davet bağlantısı: ${link}`);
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
        disabled={randomBusy || (!!me && !canSelect)}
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
    locked: !selectionOpen || !purchaseOpen || (!!me && !joined),
    onPick,
  };

  const progressMessage = !round
    ? "Yeni el açıldığında katılımcı sayısı burada görünecek."
    : remainingNeeded > 0
      ? `Oyunun başlaması için ${remainingNeeded} katılımcı daha gerekli. Satın alma, katılımcı şartı sağlanınca açılır.`
      : purchaseOpen
        ? "Satın alma işlemi açılmıştır! Kareler boştadır; tıklayarak veya rastgele seçerek karelerinizi alabilirsiniz."
        : extraJoinLeft !== null
          ? `Katılımcı şartı sağlandı! Ek katılım süresi: ${extraJoinLeft} sn. Bu sürede yeni oyuncular katılabilir; kare seçimi süre bitince açılacak.`
          : extraJoinEnded
            ? "Ek katılım süresi doldu; kare seçimi açılıyor…"
            : "Katılım açık; yeterli katılımcıya ulaşılınca ek katılım süresi başlar.";

  return (
    <div id="top" className="home-page">
      <main className="home-root mx-auto w-full max-w-[1480px] px-3 py-4 md:px-5 lg:py-5">
        <h1 className="sr-only">WoltTombala oyun ekranı</h1>

        {offline && (
          <div className="mb-3 overflow-hidden rounded-lg">
            <ErrorNote message="Sunucu bağlantısı kesildi, yeniden deneniyor…" onRetry={refresh} />
          </div>
        )}

        <section className="home-top" aria-label="Wolt Tombala tanıtım ve bilgilendirme">
          <div className="home-hero">
            <div className="home-hero-copy">
              <span className="home-hero-kicker">Canlı Tombala Heyecanı</span>
              <h2 className="home-hero-title">
                Wolt <em>Tombala</em>
              </h2>
              <p className="home-hero-slogan">Şansını Dene, Ödülü Kap!</p>
            </div>
            <div className="home-hero-jackpot">
              <Crown className="home-jackpot-crown" size={36} aria-hidden />
              <span className="home-jackpot-label">Büyük Ödül</span>
              <strong className="home-jackpot-value">
                {formatNumber(prize)}
                <small>₺</small>
              </strong>
              <a href="#oyun-tablosu" className="home-hero-cta">
                <Play size={16} aria-hidden /> Hemen Oyna!
              </a>
            </div>
          </div>

          <div id="bilgilendirme" className="home-assistant home-top-assistant scroll-mt-24">
            {!assistant.hidden ? (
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
                rules={snapshot?.rules ?? []}
                infoUrl={snapshot?.infoUrl ?? ""}
                onJoin={joinGame}
                onOpenBoard={() => setFullView(true)}
                onFocusBoard={() =>
                  document.getElementById("oyun-tablosu")?.scrollIntoView({ behavior: "smooth", block: "start" })
                }
              />
            ) : (
              <section aria-label="Bilgilendirme" className="home-side-card home-ticker-card">
                <div className="flex items-center gap-2">
                  <Megaphone size={14} className="shrink-0 text-gold" aria-hidden />
                  <span className="text-[11px] font-extrabold tracking-[0.12em] text-gold uppercase">Bilgilendirme</span>
                </div>
                <div className="mt-1 rounded-md border border-line/60 bg-black/25 px-2.5 py-1.5">
                  <InfoTicker rules={snapshot?.rules ?? []} infoUrl={snapshot?.infoUrl ?? ""} />
                </div>
              </section>
            )}
          </div>
        </section>

        <div className="home-layout">
          <aside className="home-left" aria-label="Oyun menüsü ve bilgileri">
            <section className="home-side-card home-menu">
              <nav aria-label="Sayfa bölümleri">
                <ul>
                  {HOME_MENU.map(({ href, label, icon: Icon, active }) => (
                    <li key={href}>
                      <a href={href} className={`home-menu-link ${active ? "is-active" : ""}`} aria-current={active ? "page" : undefined}>
                        <span className="home-menu-icon">
                          <Icon size={16} aria-hidden />
                        </span>
                        {label}
                      </a>
                    </li>
                  ))}
                </ul>
              </nav>
            </section>

            <section className="home-invite">
              <div className="home-invite-gift" aria-hidden>
                <Gift size={40} />
              </div>
              <h2>Davet Et</h2>
              <p>Bonus Kazan!</p>
              <button type="button" className="home-invite-btn" onClick={() => void copyInvite()}>
                <UserPlus size={15} aria-hidden /> Davet Et
              </button>
            </section>

            <section className="home-side-card home-info">
              <h2 className="home-card-title">
                <Zap size={15} aria-hidden /> Oyun Bilgileri
              </h2>
              <dl className="home-info-list">
                <div className="home-info-row">
                  <span className="home-info-icon">
                    <Trophy size={15} aria-hidden />
                  </span>
                  <div>
                    <dt>Aktif Oyun</dt>
                    <dd className="text-gold">#{round?.id ?? "—"}</dd>
                  </div>
                </div>
                <div className="home-info-row">
                  <span className="home-info-icon">
                    <Clock3 size={15} aria-hidden />
                  </span>
                  <div>
                    <dt>Başlangıç</dt>
                    <dd>
                      {startDate}
                      {startTime && <small>{startTime}</small>}
                    </dd>
                  </div>
                </div>
                <div className="home-info-row">
                  <span className="home-info-icon">
                    <Clock3 size={15} aria-hidden />
                  </span>
                  <div>
                    <dt>Bitiş</dt>
                    <dd>
                      {endDate}
                      {endTime && <small>{endTime}</small>}
                    </dd>
                  </div>
                </div>
                <div className="home-info-row">
                  <span className="home-info-icon">
                    <Users size={15} aria-hidden />
                  </span>
                  <div>
                    <dt>Kişi Sayısı</dt>
                    <dd className="text-gold">{formatNumber(participants)}</dd>
                    <small className="home-info-goal">Hedef: {formatNumber(minParticipants)} katılımcı</small>
                  </div>
                </div>
              </dl>
            </section>

            <section className="home-side-card home-mycells">
              <h2 className="home-card-title">
                <Ticket size={15} aria-hidden /> Karelerim
                <span className="home-count-pill">{myCells.length}</span>
              </h2>
              {myCells.length ? (
                <>
                  <div className="home-mycell-list">
                    {myCells.map((cell) => (
                      <span key={cell}>{cell}</span>
                    ))}
                  </div>
                  <p className="home-mycells-total">{formatNumber(myCells.length * price)} kredi</p>
                </>
              ) : (
                <p className="home-side-empty">
                  {me ? "Henüz kare almadınız." : "Karelerinizi görmek için giriş yapın."}
                </p>
              )}
            </section>

            <div className="home-float-ball" aria-hidden>
              33
            </div>
          </aside>

          <section id="oyun-tablosu" className="home-game scroll-mt-24" aria-label="Oyun tablosu">
            <div className="home-game-head">
              <Countdown variant="hero" round={round} running={running} serverNow={serverNow} />
              <div className="home-game-head-side">
                <span className="home-round-badge">
                  Oyun No: <strong>#{round?.id ?? "—"}</strong>
                </span>
                <button
                  type="button"
                  className="home-fullbtn"
                  onClick={() => setFullView(true)}
                  disabled={!snapshot || capacity <= 0}
                  title="Tüm tabloyu tam ekran göster"
                >
                  <Grid3x3 size={15} aria-hidden /> Tüm Tablo
                </button>
              </div>
            </div>

            {(maintenance.active || cancelledRecently || (snapshot && !running)) && (
              <div className="home-alerts">
                {maintenance.active && (
                  <p role="alert" className="home-alert danger">
                    Bakım modu: {maintenance.message || "Sistem bakım çalışmasında. Kısa süre sonra tekrar deneyin."}
                  </p>
                )}
                {cancelledRecently && lastCancelled && (
                  <p role="status" className="home-alert info">
                    El #{lastCancelled.roundId} iptal edildi; yeni el başlatıldı.
                  </p>
                )}
                {snapshot && !running && (
                  <p className="home-alert info">
                    Turlar yönetici tarafından durduruldu.
                    {round && " Devam eden el tamamlandıktan sonra yeni el açılmaz."}
                  </p>
                )}
              </div>
            )}

            <div className="home-progress">
              <div className="home-progress-top">
                <span className="home-progress-title">
                  <Users size={15} aria-hidden /> Oyuna Katılan Katılımcılar
                </span>
                <strong className="home-progress-count" aria-live="polite">
                  {participants} / {minParticipants} KATILIMCI
                </strong>
              </div>
              <div className="home-progress-bar" title="Katılımcı ilerlemesi">
                <span
                  className={remainingNeeded === 0 ? "is-full" : ""}
                  style={{ width: `${Math.min(100, (participants / Math.max(1, minParticipants)) * 100)}%` }}
                />
              </div>
              <p className={`home-progress-msg ${remainingNeeded === 0 ? "is-ready" : ""}`}>{progressMessage}</p>
              <p className="home-progress-meta">
                Tablo kapasitesi: <strong>{formatNumber(capacity)} kare</strong>
                {round?.maxBoxesPerPlayer !== null && round?.maxBoxesPerPlayer !== undefined
                  ? ` · Oyuncu başına en fazla ${formatNumber(round.maxBoxesPerPlayer)} kare`
                  : ""}
                {" · "}Katılımcı sayısı arttıkça tablo otomatik büyür.
              </p>
            </div>

            <div className="home-game-body">
              <div className="home-tombola">
                <TombolaArt />
              </div>

              <div className="home-board-wrap">
                <div className="home-board-head">
                  <h3 className="home-board-title">
                    Kareler <span>· {formatNumber(capacity)} kare · kare {price} kredi</span>
                  </h3>
                  <Legend />
                </div>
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
                  <Board mode="page" {...boardProps} />
                )}
              </div>
            </div>

            <div className="home-buybar">
              {joined ? (
                <div className="home-qty" role="group" aria-label="Rastgele kare adedi">
                  <button
                    type="button"
                    className="home-qty-btn"
                    onClick={() => stepQuantity(-1)}
                    disabled={qtyIndex <= 0}
                    aria-label="Kare adedini azalt"
                  >
                    <Minus size={20} aria-hidden />
                  </button>
                  <div className="home-qty-info">
                    <span className="home-qty-main">
                      <Ticket size={15} aria-hidden /> {quantity} Kare
                    </span>
                    <span className="home-qty-sub">{formatNumber(quantity * price)} kredi</span>
                  </div>
                  <button
                    type="button"
                    className="home-qty-btn"
                    onClick={() => stepQuantity(1)}
                    disabled={qtyIndex >= RANDOM_QUANTITIES.length - 1}
                    aria-label="Kare adedini artır"
                  >
                    <Plus size={20} aria-hidden />
                  </button>
                </div>
              ) : (
                <div className="home-qty home-qty-static">
                  <div className="home-qty-info">
                    <span className="home-qty-main">
                      <Ticket size={15} aria-hidden /> 1 Kare
                    </span>
                    <span className="home-qty-sub">{formatNumber(price)} kredi</span>
                  </div>
                </div>
              )}

              {joined ? (
                <button
                  type="button"
                  className="home-cta"
                  onClick={buyRandom}
                  disabled={randomBusy || (!!me && !canSelect)}
                >
                  {randomBusy ? <Spinner size={20} /> : <Shuffle size={20} aria-hidden />} Rastgele Al
                </button>
              ) : (
                <button type="button" className="home-cta" onClick={joinGame} disabled={joinBusy}>
                  {joinBusy ? <Spinner size={20} /> : <Play size={20} aria-hidden />} Katıl
                </button>
              )}
            </div>

            {joined && round?.status === "open" && selectionOpen && (
              <p className="home-joined-note">
                <Check size={14} aria-hidden />
                {purchaseOpen
                  ? "Katıldınız — kare seçebilirsiniz. Karelere tıklayın veya rastgele alın."
                  : extraJoinLeft !== null
                    ? `Katıldınız — ek katılım süresi (${extraJoinLeft} sn).`
                    : extraJoinEnded
                      ? "Katıldınız — kare seçimi açılıyor."
                      : "Katıldınız — katılımcı şartı bekleniyor."}
              </p>
            )}
          </section>

          <aside className="home-right" aria-label="Canlı oyuncular ve ödül havuzu">
            <section className="home-side-card home-live" aria-label="Canlı oyuncular">
              <h2 className="home-live-title">
                <span className="home-live-dot" aria-hidden /> Canlı Oyuncular
              </h2>
              <p className="home-live-count">{formatNumber(participants)} Kişi</p>
              {livePlayers.length ? (
                <ul className="home-live-list">
                  {livePlayers.map((player) => (
                    <li key={player.name} className="home-live-row">
                      <span className="home-live-avatar" style={{ background: avatarColor(player.name) }} aria-hidden>
                        {initialsOf(player.name)}
                      </span>
                      <span className="home-live-name" title={maskUsername(player.name)}>
                        {maskUsername(player.name)}
                        {player.me && <small> Siz</small>}
                      </span>
                      <span className={`home-live-status ${player.won ? "won" : ""}`}>
                        {player.won ? (
                          <>
                            <Trophy size={12} aria-hidden /> Kazandı
                          </>
                        ) : (
                          <>
                            <Ticket size={12} aria-hidden /> {player.cells} kare
                          </>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="home-live-empty">Henüz kare seçilmedi. İlk kareyi sen al!</p>
              )}
              {participants > livePlayers.length && (
                <p className="home-live-more">+{formatNumber(participants - livePlayers.length)} katılımcı daha</p>
              )}
            </section>

            <section id="odul-havuzu" className="home-side-card home-pool scroll-mt-24" aria-label="Ödül havuzu">
              <h2 className="home-pool-title">Ödül Havuzu</h2>
              <div className="home-pool-coins" aria-hidden>
                <span />
                <span />
                <span />
                <span />
                <span />
              </div>
              <div className="home-pool-amount">
                {formatNumber(prize)}
                <small>₺</small>
              </div>
              <p className="home-pool-sub">
                {round ? `El #${round.id} · ${formatNumber(price)} kredi / kare` : "Yeni el bekleniyor"}
              </p>
            </section>

            {me?.role === "member" && (
              <div className="home-chat-slot">
                <ChatPanel me={me} />
              </div>
            )}
          </aside>

          <div className="home-winners-slot">
            <InfoPanel winners={snapshot?.winners ?? []} todayWon={snapshot?.todayWon ?? 0} myName={myName} />
          </div>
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
            myName={myName}
            onClose={closeCelebration}
          />
        )}
      </main>
    </div>
  );
}
