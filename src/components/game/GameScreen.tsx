"use client";

import {
  BarChart3,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Crown,
  Gift,
  Grid3x3,
  HelpCircle,
  Home,
  Maximize,
  Megaphone,
  MessageCircle,
  Minus,
  Play,
  Plus,
  Shuffle,
  Ticket,
  Timer,
  Trophy,
  UserRound,
  Users,
  X,
  Zap,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type TouchEvent as ReactTouchEvent,
} from "react";
import { useSession, useToast } from "@/components/providers";
import { FOCUS_LOGIN_EVENT, HomeGuestAuth, HomeUserMenu } from "@/components/TopBar";
import { EmptyState, Loading, Spinner } from "@/components/ui";
import { api } from "@/lib/client";
import { displayName } from "@/lib/avatars";
import {
  CELL_PRICE,
  DEFAULT_MIN_PARTICIPANTS,
  phaseAt,
  RANDOM_QUANTITIES,
  WINNER_ANIMATION_MS,
} from "@/lib/constants";
import { formatDateTime, formatNumber, maskUsername } from "@/lib/format";
import { PAYOUT_PLACE_LABELS } from "@/lib/payouts";
import { Board } from "./Board";
import { ChatPanel } from "./ChatPanel";
import { Countdown } from "./Countdown";
import { CroupierAssistant } from "./CroupierAssistant";
import { InfoPanel } from "./InfoPanel";
import { InfoTicker } from "./InfoTicker";
import { Stage } from "./Stage";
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

const PAGES = ["Ana Sayfa", "Turnuvalar", "Ödüller", "Sıralama", "SSS"] as const;
const PAGE_ICONS = [Home, Trophy, Gift, BarChart3, HelpCircle];

const AVATAR_COLORS = ["#ff7a59", "#3b82f6", "#a855f7", "#14b8a6", "#f59e0b", "#ec4899"];

function avatarColor(name: string) {
  return AVATAR_COLORS[[...name].reduce((total, char) => total + char.charCodeAt(0), 0) % AVATAR_COLORS.length];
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

function clock5(ms: number) {
  if (!ms) return "";
  const [, time] = formatDateTime(ms).split(" ");
  return time ?? "";
}

function newRequestId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** Calls onStep(1) for a swipe to the left (next page) and onStep(-1) for a swipe to the right. */
function useSwipe(onStep: (step: 1 | -1) => void, enabled: () => boolean) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);

  // Coordinates in the stage's own axes, which differ from the screen's when it is rotated.
  const point = (el: Element, x: number, y: number) =>
    el.closest(".wt-stage")?.hasAttribute("data-rotated") ? { x: y, y: -x } : { x, y };

  const begin = (target: EventTarget, el: Element, x: number, y: number) => {
    swiped.current = false;
    // Scrollable areas (winners strip, board, live list) and form fields keep their own gestures.
    const origin = target as Element | null;
    start.current =
      !enabled() || origin?.closest?.(".track, input, textarea, select, .home-board-scroll, .live ul, [data-noswipe]")
        ? null
        : point(el, x, y);
  };
  const end = (el: Element, x: number, y: number) => {
    if (!start.current) return;
    const p = point(el, x, y);
    const dx = p.x - start.current.x;
    const dy = p.y - start.current.y;
    start.current = null;
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    swiped.current = true;
    onStep(dx < 0 ? 1 : -1);
  };

  return {
    onTouchStart: (e: ReactTouchEvent) => {
      if (e.touches.length > 1) start.current = null;
      else begin(e.target, e.currentTarget, e.touches[0].clientX, e.touches[0].clientY);
    },
    onTouchEnd: (e: ReactTouchEvent) => end(e.currentTarget, e.changedTouches[0].clientX, e.changedTouches[0].clientY),
    onTouchCancel: () => {
      start.current = null;
    },
    onPointerDown: (e: ReactPointerEvent) => {
      if (e.pointerType === "mouse" && e.button === 0) begin(e.target, e.currentTarget, e.clientX, e.clientY);
    },
    onPointerUp: (e: ReactPointerEvent) => {
      if (e.pointerType === "mouse") end(e.currentTarget, e.clientX, e.clientY);
    },
    // A mouse drag that changed the page must not also press the button under it.
    onClickCapture: (e: ReactMouseEvent) => {
      if (!swiped.current) return;
      swiped.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
  };
}

function SubPage({ index, page, go, children }: { index: number; page: number; go: (page: number) => void; children: ReactNode }) {
  return (
    <div className="page sub" inert={page !== index}>
      <div className="sub-head">
        <button type="button" onClick={() => go(index - 1)}>
          <ChevronLeft size={16} aria-hidden /> {PAGES[index - 1]}
        </button>
        <h2>{PAGES[index]}</h2>
        <button
          type="button"
          onClick={() => go(index + 1)}
          style={{ visibility: index < PAGES.length - 1 ? "visible" : "hidden" }}
        >
          {PAGES[index + 1]} <ChevronRight size={16} aria-hidden />
        </button>
      </div>
      {children}
    </div>
  );
}

function Legend() {
  const items = [
    ["Boş", "free"],
    ["Dolu", "sold"],
    ["Sizin", "mine"],
    ["Kazanan", "win"],
  ];
  return (
    <ul className="wt-legend" aria-label="Kare durumları">
      {items.map(([label, tone]) => (
        <li key={tone}>
          <span className={`wt-legend-swatch ${tone}`} aria-hidden />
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
  const [page, setPage] = useState(0);
  const [chatOpen, setChatOpen] = useState(false);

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
  const soldCount = owners.size;
  const participantCount = new Set(owners.values()).size;
  const participants = round?.participants ?? participantCount;
  const minParticipants = round?.minParticipants ?? DEFAULT_MIN_PARTICIPANTS;
  const remainingNeeded = Math.max(0, minParticipants - participants);
  const lastCancelled = snapshot?.lastCancelled ?? null;
  const cancelledRecently = !!lastCancelled && now - lastCancelled.at < 15_000;
  const qtyIndex = RANDOM_QUANTITIES.indexOf(quantity as (typeof RANDOM_QUANTITIES)[number]);
  const [startDate, startTime] = dateTimeLines(round?.startedAt);
  const [endDate, endTime] = dateTimeLines(round?.endsAt);
  const progressWidth = `${Math.min(100, (participants / Math.max(1, minParticipants)) * 100)}%`;

  const swipe = useSwipe(
    (step) => setPage((current) => Math.min(PAGES.length - 1, Math.max(0, current + step))),
    () => !fullView && !chatOpen,
  );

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

  const ranking = useMemo(() => {
    const totals = new Map<string, number>();
    for (const winner of snapshot?.winners ?? []) {
      totals.set(winner.username, (totals.get(winner.username) ?? 0) + winner.prize);
    }
    return [...totals.entries()].sort((a, b) => b[1] - a[1]);
  }, [snapshot?.winners]);
  const rankingRounds = useMemo(
    () => new Set((snapshot?.winners ?? []).map((winner) => winner.roundId)).size,
    [snapshot?.winners],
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

  function quickPlay() {
    if (joined) void buyRandom();
    else void joinGame();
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

  function toggleFullscreen() {
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else if (document.documentElement.requestFullscreen) {
      void document.documentElement.requestFullscreen();
    } else {
      toast.info("Bu tarayıcıda tam ekran için Ana Ekrana Ekle'yi kullanın.");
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

  const randomControls = () => (
    <div className="wt-random">
      <div className="wt-qty-group" role="group" aria-label="Rastgele kare adedi">
        {RANDOM_QUANTITIES.map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={quantity === n}
            onClick={() => setQuantity(n)}
            className={quantity === n ? "on" : ""}
          >
            {n}
          </button>
        ))}
      </div>
      <button
        type="button"
        className="gold-pill wt-random-btn"
        onClick={() => void buyRandom()}
        disabled={randomBusy || (!!me && !canSelect)}
      >
        {randomBusy ? <Spinner size={13} /> : <Shuffle size={13} aria-hidden />}
        Rastgele al · {formatNumber(quantity * price)} kredi
      </button>
    </div>
  );

  const joinButton = () => (
    <button type="button" className="btn btn-gold btn-sm" onClick={() => void joinGame()} disabled={joinBusy}>
      {joinBusy ? <Spinner size={13} /> : <UserRound size={13} aria-hidden />}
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

  const joinedNote = purchaseOpen
    ? "Katıldınız — kare seçebilirsiniz. Karelere tıklayın veya rastgele alın."
    : extraJoinLeft !== null
      ? `Katıldınız — ek katılım süresi (${extraJoinLeft} sn).`
      : extraJoinEnded
        ? "Katıldınız — kare seçimi açılıyor."
        : "Katıldınız — katılımcı şartı bekleniyor.";

  const stripMessage = joined && round?.status === "open" && selectionOpen ? joinedNote : progressMessage;
  const stripReady = joined ? purchaseOpen : remainingNeeded === 0;
  const winners = snapshot?.winners ?? [];

  const progressBlock = (extraClass = "") => (
    <div className={`wt-progress ${extraClass}`} aria-label="Katılımcı ilerlemesi">
      <div className="wt-progress-top">
        <span>
          <Users size={11} aria-hidden /> Katılımcı
        </span>
        <strong aria-live="polite">
          {formatNumber(participants)} / {formatNumber(minParticipants)}
        </strong>
      </div>
      <div className="wt-progress-bar" title="Katılımcı ilerlemesi">
        <span className={remainingNeeded === 0 ? "is-full" : ""} style={{ width: progressWidth }} />
      </div>
      <p className={stripReady ? "is-ready" : ""} title={stripMessage}>
        {stripMessage}
      </p>
    </div>
  );

  return (
    <Stage>
      <main className="game" id="top">
        <header className="topbar">
          <div className="brand">
            <span className="brand-ball">
              <Crown size={13} aria-hidden />
              <b>7</b>
            </span>
            Wolt <em>Tombala</em>
          </div>
          <nav aria-label="Sayfalar">
            {PAGES.map((label, index) => {
              const Icon = PAGE_ICONS[index];
              return (
                <button
                  key={label}
                  type="button"
                  className={page === index ? "on" : ""}
                  aria-current={page === index ? "page" : undefined}
                  onClick={() => setPage(index)}
                >
                  <Icon size={15} aria-hidden /> {label}
                </button>
              );
            })}
          </nav>
          {me?.role === "member" && (
            <button
              type="button"
              className="icon-btn"
              onClick={() => setChatOpen(true)}
              aria-label="Üye sohbeti"
              title="Üye sohbeti"
            >
              <MessageCircle size={15} aria-hidden />
            </button>
          )}
          <button type="button" className="icon-btn" onClick={toggleFullscreen} aria-label="Tam ekran" title="Tam ekran">
            <Maximize size={15} aria-hidden />
          </button>
          {me ? <HomeUserMenu user={me} /> : <HomeGuestAuth />}
        </header>

        <div className="pages" {...swipe}>
          <div className="slider" style={{ transform: `translateX(-${page * 100}%)` }}>
            {/* ---------- Ana Sayfa ---------- */}
            <div className="page home" inert={page !== 0}>
              <section className="hero" aria-label="Wolt Tombala">
                <div className="hero-title">
                  <h1>
                    Wolt <em>Tombala</em>
                  </h1>
                  <p>Şansını Dene, Ödülü Kap!</p>
                </div>
                <div className="jackpot">
                  <Crown className="jackpot-crown" size={24} aria-hidden />
                  <span>Büyük Ödül</span>
                  <strong>{formatNumber(prize)}₺</strong>
                  <button type="button" onClick={quickPlay} disabled={joinBusy || randomBusy}>
                    Hemen Oyna!
                  </button>
                </div>
              </section>

              <aside className="left" aria-label="Davet ve oyun bilgileri">
                <section className="card invite">
                  <span className="invite-gift" aria-hidden>
                    🎁
                  </span>
                  <div>
                    Davet Et
                    <br />
                    Arkadaşını Çağır!
                  </div>
                  <button type="button" className="gold-pill" onClick={() => void copyInvite()}>
                    Davet Et
                  </button>
                </section>
                <section className="card info">
                  <h2>
                    <Zap size={15} aria-hidden /> Oyun Bilgileri
                  </h2>
                  <dl>
                    <div>
                      <Trophy size={17} aria-hidden />
                      <dt>Aktif Oyun</dt>
                      <dd className="gold">#{round?.id ?? "—"}</dd>
                    </div>
                    <div>
                      <Clock3 size={17} aria-hidden />
                      <dt>Başlangıç</dt>
                      <dd>
                        {startDate}
                        {startTime && (
                          <>
                            <br />
                            {startTime}
                          </>
                        )}
                      </dd>
                    </div>
                    <div>
                      <Timer size={17} aria-hidden />
                      <dt>{round?.status === "drawn" ? "Çekiliş" : "Bitiş"}</dt>
                      <dd>
                        {endDate}
                        {endTime && (
                          <>
                            <br />
                            {endTime}
                          </>
                        )}
                      </dd>
                    </div>
                    <div>
                      <Users size={17} aria-hidden />
                      <dt>Kişi Sayısı</dt>
                      <dd className="gold">{formatNumber(participants)}</dd>
                    </div>
                  </dl>
                </section>
              </aside>

              <section id="oyun-tablosu" className="board-panel" aria-label="Oyun tablosu">
                <div className="machine" aria-hidden>
                  <TombolaArt />
                </div>
                <div className="play">
                  <div className="play-head">
                    <Countdown round={round} running={running} serverNow={serverNow} />
                    <span className="round-no">
                      Oyun No: <b>#{round?.id ?? "—"}</b>
                    </span>
                    <button
                      type="button"
                      className="icon-btn wt-fullbtn"
                      onClick={() => setFullView(true)}
                      disabled={!snapshot || capacity <= 0}
                      aria-label="Tüm tabloyu göster"
                      title="Tüm tabloyu göster"
                    >
                      <Grid3x3 size={15} aria-hidden />
                    </button>
                  </div>

                  {progressBlock()}

                  {(maintenance.active || cancelledRecently || (snapshot && !running)) && (
                    <div className="wt-alerts">
                      {maintenance.active && (
                        <p role="alert" className="wt-alert danger">
                          Bakım modu: {maintenance.message || "Sistem bakım çalışmasında. Kısa süre sonra tekrar deneyin."}
                        </p>
                      )}
                      {cancelledRecently && lastCancelled && (
                        <p role="status" className="wt-alert info">
                          El #{lastCancelled.roundId} iptal edildi; yeni el başlatıldı.
                        </p>
                      )}
                      {snapshot && !running && (
                        <p className="wt-alert info">
                          Turlar yönetici tarafından durduruldu.
                          {round && " Devam eden el tamamlandıktan sonra yeni el açılmaz."}
                        </p>
                      )}
                    </div>
                  )}

                  {!snapshot ? (
                    <div className="wt-board-state">
                      <Loading label="Oyun tablosu yükleniyor…" />
                    </div>
                  ) : !round ? (
                    <div className="wt-board-state">
                      <EmptyState title="Henüz el açılmadı" text="Turlar başlatıldığında oyun tablosu burada görünecek." />
                    </div>
                  ) : capacity <= 0 ? (
                    <div className="wt-board-state">
                      <EmptyState
                        title="Kutular henüz oluşturulmadı"
                        text={`Minimum ${formatNumber(minParticipants)} katılımcıya ulaşılınca kutular katılımcı sayısına göre oluşturulacak.`}
                      />
                    </div>
                  ) : (
                    <Board mode="page" {...boardProps} />
                  )}

                  <div className="buybar">
                    {joined ? (
                      <div className="stepper" role="group" aria-label="Rastgele kare adedi">
                        <button
                          type="button"
                          onClick={() => stepQuantity(-1)}
                          disabled={qtyIndex <= 0}
                          aria-label="Kare adedini azalt"
                        >
                          <Minus size={18} aria-hidden />
                        </button>
                        <span>
                          <b>
                            <Ticket size={13} aria-hidden /> {quantity} Kare
                          </b>
                          <small>{formatNumber(quantity * price)} kredi</small>
                        </span>
                        <button
                          type="button"
                          onClick={() => stepQuantity(1)}
                          disabled={qtyIndex >= RANDOM_QUANTITIES.length - 1}
                          aria-label="Kare adedini artır"
                        >
                          <Plus size={18} aria-hidden />
                        </button>
                      </div>
                    ) : (
                      <div className="stepper is-static">
                        <span>
                          <b>
                            <Ticket size={13} aria-hidden /> 1 Kare
                          </b>
                          <small>{formatNumber(price)} kredi</small>
                        </span>
                      </div>
                    )}
                    {joined ? (
                      <button
                        type="button"
                        className="cta"
                        onClick={() => void buyRandom()}
                        disabled={randomBusy || (!!me && !canSelect)}
                      >
                        {randomBusy ? <Spinner size={20} /> : <Shuffle size={20} aria-hidden />} Rastgele Al
                      </button>
                    ) : (
                      <button type="button" className="cta" onClick={() => void joinGame()} disabled={joinBusy}>
                        {joinBusy ? <Spinner size={20} /> : <Play size={20} aria-hidden />} Katıl
                      </button>
                    )}
                  </div>
                </div>
              </section>

              <aside className="right" aria-label="Canlı oyuncular ve ödül havuzu">
                <section className="card live" aria-label="Canlı oyuncular">
                  <h2>
                    <i aria-hidden /> Canlı Oyuncular
                  </h2>
                  <p>
                    {formatNumber(participants)} kişi · {formatNumber(soldCount)}/{formatNumber(capacity)} kare
                  </p>
                  <ul>
                    {livePlayers.length === 0 && <li className="wt-live-empty">Henüz kare seçilmedi. İlk kareyi sen al!</li>}
                    {livePlayers.map((player) => (
                      <li key={player.name}>
                        <span className="wt-avatar" style={{ background: avatarColor(player.name) }} aria-hidden>
                          {initialsOf(player.name)}
                        </span>
                        <span title={maskUsername(player.name)}>
                          {player.me && me ? displayName(me.nickname, me.username) : maskUsername(player.name)}
                          <small>
                            {player.won ? "Kazandı" : `${player.cells} kare`}
                            {player.me && !player.won ? " · Siz" : ""}
                          </small>
                        </span>
                        {player.won ? (
                          <Trophy size={15} aria-hidden />
                        ) : (
                          <Ticket size={15} aria-hidden />
                        )}
                      </li>
                    ))}
                  </ul>
                  {participants > livePlayers.length && (
                    <p className="wt-live-more">+{formatNumber(participants - livePlayers.length)} katılımcı daha</p>
                  )}
                </section>
                <section id="odul-havuzu" className="card pool" aria-label="Ödül havuzu">
                  <h2>Ödül Havuzu</h2>
                  <span aria-hidden>💰</span>
                  <strong>{formatNumber(prize)}₺</strong>
                </section>
              </aside>

              <InfoPanel winners={winners} todayWon={snapshot?.todayWon ?? 0} myName={myName} />
            </div>

            {/* ---------- Turnuvalar ---------- */}
            <SubPage index={1} page={page} go={setPage}>
              <div className="tiles">
                <article className="tile highlight wt-turnuva">
                  <h3>Aktif El #{round?.id ?? "—"}</h3>
                  {round ? (
                    <Countdown round={round} running={running} serverNow={serverNow} />
                  ) : (
                    <p>Henüz aktif bir el yok.</p>
                  )}
                  <p className="wt-turnuva-meta">
                    {formatNumber(soldCount)}/{formatNumber(capacity)} kare dolu · {formatNumber(participants)} oyuncu · Kare{" "}
                    {formatNumber(price)} kredi
                  </p>
                  {progressBlock("is-wide")}
                  <p className="wt-turnuva-meta">
                    Tablo kapasitesi: <strong>{formatNumber(capacity)} kare</strong>
                    {round?.maxBoxesPerPlayer !== null && round?.maxBoxesPerPlayer !== undefined
                      ? ` · Oyuncu başına en fazla ${formatNumber(round.maxBoxesPerPlayer)} kare`
                      : ""}
                    {" · "}Katılımcı sayısı arttıkça tablo otomatik büyür.
                  </p>
                  <div className="wt-turnuva-actions">
                    <button type="button" className="gold-pill" onClick={() => setPage(0)}>
                      Oyuna Git
                    </button>
                    {!joined && round?.status === "open" && selectionOpen && joinButton()}
                  </div>
                </article>
                <article className="tile wide wt-list-tile">
                  <h3>Geçmiş Eller</h3>
                  {winners.length === 0 ? (
                    <p>Henüz tamamlanan el yok.</p>
                  ) : (
                    <ul>
                      {winners.map((w, index) => (
                        <li key={`${w.roundId}-${w.place}-${w.username}-${w.cell}-${index}`}>
                          <span>
                            El #{w.roundId} · {w.username === myName ? "Siz" : maskUsername(displayName(w.nickname, w.username))}
                            {w.cell > 0 ? ` · Kare ${w.cell}` : ""} ·{" "}
                            {w.place === "full" ? "Tam İsabet" : PAYOUT_PLACE_LABELS[w.place]}
                            {w.at > 0 ? ` · ${clock5(w.at)}` : ""}
                          </span>
                          <b>+{formatNumber(w.prize)}₺</b>
                        </li>
                      ))}
                    </ul>
                  )}
                </article>
              </div>
            </SubPage>

            {/* ---------- Ödüller ---------- */}
            <SubPage index={2} page={page} go={setPage}>
              <div className="tiles is-column">
                <div className="tile-row">
                  <article className="tile highlight">
                    <span className="emoji" aria-hidden>
                      🏆
                    </span>
                    <h3>Büyük Ödül</h3>
                    <strong>{formatNumber(prize)}₺</strong>
                    <p>Her elde dağıtım algoritmasına göre kazananlara verilir; tam isabet çıkmazsa teselli ikramiyesi dağıtılır.</p>
                  </article>
                  <article className="tile">
                    <span className="emoji" aria-hidden>
                      🎟️
                    </span>
                    <h3>Kare Bedeli</h3>
                    <strong>{formatNumber(price)} kredi</strong>
                    <p>Ne kadar çok kare, o kadar çok şans. Kareler seçim açıldığında tıklanarak veya rastgele alınabilir.</p>
                  </article>
                  <article className="tile">
                    <span className="emoji" aria-hidden>
                      💰
                    </span>
                    <h3>Ödül Havuzu</h3>
                    <strong>{formatNumber(prize)}₺</strong>
                    <p>
                      Bugün dağıtılan: <b>{formatNumber(snapshot?.todayWon ?? 0)}₺</b>
                    </p>
                    <p>
                      El #{round?.id ?? "—"} · {formatNumber(price)} kredi / kare
                    </p>
                  </article>
                </div>
                <article className="tile wt-mycells-tile">
                  <h3>
                    Karelerim {myCells.length > 0 && <i className="wt-count">{myCells.length}</i>}
                  </h3>
                  {myCells.length ? (
                    <>
                      <div className="wt-mycell-list">
                        {myCells.map((cell) => (
                          <span key={cell} className={cell === winningCell ? "is-win" : undefined}>
                            {cell}
                          </span>
                        ))}
                      </div>
                      <p>
                        Toplam <b>{formatNumber(myCells.length * price)} kredi</b> ·{" "}
                        {winningCell && myCells.includes(winningCell) ? "Kazanan kare sizde! 🎉" : "Bol şans!"}
                      </p>
                    </>
                  ) : (
                    <p>{me ? "Henüz kare almadınız. Ana sayfadaki tablodan kare alabilirsiniz." : "Karelerinizi görmek için giriş yapın."}</p>
                  )}
                </article>
              </div>
            </SubPage>

            {/* ---------- Sıralama ---------- */}
            <SubPage index={3} page={page} go={setPage}>
              <div className="tiles">
                <article className="tile wide wt-list-tile">
                  <h3>{rankingRounds > 0 ? `Son ${rankingRounds} elde en çok kazananlar` : "En Çok Kazananlar"}</h3>
                  {ranking.length === 0 && <p>İlk çekilişin ardından sıralama burada görünecek.</p>}
                  <ul>
                    {ranking.map(([name, total], index) => (
                      <li key={name}>
                        <span>
                          {index + 1}. {name === myName ? "Siz" : maskUsername(name)}
                        </span>
                        <b>{formatNumber(total)}₺</b>
                      </li>
                    ))}
                  </ul>
                </article>
                <article className="tile">
                  <span className="emoji" aria-hidden>
                    📊
                  </span>
                  <h3>Bugünkü Özet</h3>
                  <ul className="wt-summary">
                    <li>
                      <span>Bugün dağıtılan</span>
                      <b>{formatNumber(snapshot?.todayWon ?? 0)}₺</b>
                    </li>
                    <li>
                      <span>Aktif el</span>
                      <b>#{round?.id ?? "—"}</b>
                    </li>
                    <li>
                      <span>Katılımcı</span>
                      <b>{formatNumber(participants)}</b>
                    </li>
                    <li>
                      <span>Satılan kare</span>
                      <b>
                        {formatNumber(soldCount)} / {formatNumber(capacity)}
                      </b>
                    </li>
                  </ul>
                </article>
              </div>
            </SubPage>

            {/* ---------- SSS ---------- */}
            <SubPage index={4} page={page} go={setPage}>
              <div className="tiles">
                <article id="bilgilendirme" className="tile wide tile-assistant">
                  {!assistant.hidden && snapshot ? (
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
                      rules={snapshot.rules ?? []}
                      infoUrl={snapshot.infoUrl ?? ""}
                      onJoin={joinGame}
                      onOpenBoard={() => setFullView(true)}
                      onFocusBoard={() => setPage(0)}
                    />
                  ) : (
                    <section aria-label="Bilgilendirme" className="wt-ticker-fallback">
                      <div className="wt-ticker-head">
                        <Megaphone size={14} aria-hidden /> Bilgilendirme
                      </div>
                      <div className="wt-ticker-box">
                        <InfoTicker rules={snapshot?.rules ?? []} infoUrl={snapshot?.infoUrl ?? ""} />
                      </div>
                      {(snapshot?.rules ?? []).length > 0 && (
                        <ul className="wt-rules">
                          {(snapshot?.rules ?? []).map((rule, index) => (
                            <li key={index}>{rule}</li>
                          ))}
                        </ul>
                      )}
                    </section>
                  )}
                </article>
                <article className="tile">
                  <span className="emoji" aria-hidden>
                    🎯
                  </span>
                  <h3>Nasıl oynanır?</h3>
                  <p>
                    Önce <b>Oyuna Katıl</b>&apos;a basın. Yeterli katılımcıya ulaşılınca kareler açılır; boş bir kareye
                    dokunun veya adet seçip <b>Rastgele Al</b>&apos;a basın.
                  </p>
                  <p>
                    Her kare <b>{formatNumber(price)} kredi</b>dir.
                  </p>
                </article>
                <article className="tile">
                  <span className="emoji" aria-hidden>
                    🍀
                  </span>
                  <h3>Kazanan nasıl seçilir?</h3>
                  <p>
                    Süre bitince satılan kareler arasından sunucuda rastgele bir kare çekilir. Tam isabet çıkmazsa en yakın
                    karelere teselli ikramiyesi dağıtılır.
                  </p>
                </article>
              </div>
            </SubPage>
          </div>
        </div>

        {fullView && capacity > 0 && (
          <div role="dialog" aria-label="Tüm tablo" className="wt-fullview">
            <div className="wt-fullview-bar">
              <span className="wt-fullview-title">
                <Grid3x3 size={15} aria-hidden /> Tüm Tablo{round ? ` · El #${round.id}` : ""}
              </span>
              <Countdown compact round={round} running={running} serverNow={serverNow} />
              <Legend />
              {round?.status === "open" && selectionOpen && !joined && !purchaseOpen && joinButton()}
              {round?.status === "open" && selectionOpen && joined && (
                <span className="wt-joined-tag">
                  <Check size={12} aria-hidden /> Katıldınız
                </span>
              )}
              {randomControls()}
              <button
                type="button"
                className="icon-btn wt-fullview-close"
                onClick={() => setFullView(false)}
                aria-label="Kapat"
                title="Kapat"
              >
                <X size={15} aria-hidden />
              </button>
            </div>
            <div className="wt-fullview-board">
              <Board mode="fit" {...boardProps} />
            </div>
          </div>
        )}

        {chatOpen && me?.role === "member" && (
          <div className="wt-overlay" onClick={() => setChatOpen(false)}>
            <div
              className="wt-chatbox"
              role="dialog"
              aria-modal="true"
              aria-label="Üye sohbeti"
              onClick={(event) => event.stopPropagation()}
            >
              <button
                type="button"
                className="icon-btn wt-chat-close"
                onClick={() => setChatOpen(false)}
                aria-label="Kapat"
                title="Kapat"
              >
                <X size={15} aria-hidden />
              </button>
              <ChatPanel me={me} />
            </div>
          </div>
        )}

        {offline && (
          <div className="toast is-error" role="alert">
            Sunucu bağlantısı kesildi, yeniden deneniyor…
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
    </Stage>
  );
}
