"use client";

import {
  Archive,
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Globe,
  Headset,
  Inbox,
  LayoutDashboard,
  LogOut,
  MessageCircle,
  MessageSquareText,
  RefreshCw,
  Search,
  Send,
  Shield,
  StickyNote,
  Wallet,
  X,
  Zap,
} from "lucide-react";
import Link from "next/link";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { useApi, useDebounced } from "@/components/admin/common";
import { useToast } from "@/components/providers";
import { UserAvatar } from "@/components/UserAvatar";
import { EmptyState, ErrorNote, Loading, Spinner } from "@/components/ui";
import { useRealtime } from "@/components/useRealtime";
import { displayName } from "@/lib/avatars";
import { api } from "@/lib/client";
import { SUPPORT_STATUS_LABELS, type SupportStatus } from "@/lib/constants";
import { formatDateTime, formatNumber, formatPhone } from "@/lib/format";
import type {
  SupportListResponse,
  SupportMemberInfo,
  SupportMessageRow,
  SupportThreadDetail,
  SupportThreadRow,
} from "@/lib/types";

type TabKey = "open" | "active" | "answered" | "closed";
type ComposerMode = "reply" | "note";
type AdminSession = { id: number; username: string; nickname: string | null; avatar: "bay" | "bayan" };

const STATUSES: SupportStatus[] = ["open", "answered", "closed"];
const PAGE_SIZE = 50;

const TABS: { key: TabKey; label: string }[] = [
  { key: "open", label: "Bekleyen" },
  { key: "active", label: "Aktif" },
  { key: "answered", label: "Cevaplanan" },
  { key: "closed", label: "Arşiv" },
];

const NAV_TABS: { key: TabKey; label: string; icon: typeof MessageCircle }[] = [
  { key: "active", label: "Canlı Chatler", icon: MessageCircle },
  { key: "open", label: "Bekleyen Talepler", icon: Inbox },
  { key: "answered", label: "Cevaplananlar", icon: CheckCircle2 },
  { key: "closed", label: "Chat Arşivi", icon: Archive },
];

const STATUS_PILL: Record<SupportStatus, string> = {
  open: "border-amber-400/40 bg-amber-400/10 text-amber-200",
  answered: "border-emerald-400/40 bg-emerald-400/10 text-emerald-200",
  closed: "border-white/15 bg-white/5 text-ink/50",
};

const CANNED_REPLIES: { title: string; body: string }[] = [
  {
    title: "Karşılama",
    body: "Merhaba, WoltTombala canlı desteğe hoş geldiniz. Size nasıl yardımcı olabilirim?",
  },
  {
    title: "İnceleme",
    body: "Talebinizi ilgili ekibe ilettim. Kontrol edilip en kısa sürede tarafınıza dönüş yapılacaktır. Anlayışınız için teşekkür ederiz.",
  },
  {
    title: "Ödeme kontrolü",
    body: "Ödeme bildiriminiz kontrol ediliyor. İşlem tamamlandığında krediniz hesabınıza yansıyacak ve tarafınıza bilgi verilecektir.",
  },
  {
    title: "Çekim talebi",
    body: "Çekim talebiniz alınmıştır. Kontrol sürecinin ardından ödemeniz işleme alınacaktır.",
  },
  {
    title: "Kurallar",
    body: "Kredi ve ödül kuralları hakkında detaylı bilgiyi oyun ekranındaki bilgilendirme alanından inceleyebilirsiniz.",
  },
  {
    title: "Kapanış",
    body: "Başka bir konuda yardımcı olabilir miyim? İyi oyunlar dileriz.",
  },
];

const clockFormat = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "Europe/Istanbul",
  hour: "2-digit",
  minute: "2-digit",
});
const shortDateFormat = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "Europe/Istanbul",
  day: "2-digit",
  month: "2-digit",
});
const dayKeyFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Istanbul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function clockTime(value: string) {
  return clockFormat.format(new Date(value));
}

function shortTime(value: string) {
  const date = new Date(value);
  return dayKeyFormat.format(date) === dayKeyFormat.format(new Date())
    ? clockFormat.format(date)
    : shortDateFormat.format(date);
}

function searchKey(value: string) {
  return value.toLocaleLowerCase("tr-TR");
}

function InfoRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="shrink-0 text-ink/40">{label}</dt>
      <dd className="min-w-0 text-right font-bold break-words text-ink/80">{value}</dd>
    </div>
  );
}

function MessageBubble({
  message,
  member,
  thread,
}: {
  message: SupportMessageRow;
  member: SupportMemberInfo | null;
  thread: SupportThreadRow;
}) {
  if (message.internal) {
    return (
      <div className="mx-auto flex max-w-[92%] items-start gap-2.5 rounded-xl border border-dashed border-gold/40 bg-gold/[0.06] px-3 py-2.5">
        <StickyNote size={16} className="mt-0.5 shrink-0 text-gold" aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-[10px] font-extrabold tracking-wide text-gold/80 uppercase">
            <span>İç Not</span>
            <span className="font-bold tracking-normal text-ink/40 normal-case">· sadece yöneticiler görür</span>
            <span className="ml-auto font-bold text-ink/35 tabular-nums">{clockTime(message.createdAt)}</span>
          </div>
          <p className="mt-1 text-sm leading-relaxed break-words whitespace-pre-wrap text-ink/85">{message.body}</p>
          <p className="mt-1 text-[10px] text-ink/35">{message.senderUsername ?? "Destek"}</p>
        </div>
      </div>
    );
  }

  const own = message.senderRole === "admin";
  return (
    <div className={`flex items-end gap-2 ${own ? "justify-end" : "justify-start"}`}>
      {!own && <UserAvatar avatar={member?.avatar ?? thread.avatar} size={28} className="mb-0.5" />}
      <div
        className={`max-w-[84%] rounded-2xl px-3.5 py-2.5 shadow-sm sm:max-w-[72%] ${
          own
            ? "rounded-br-md bg-gold text-black"
            : "rounded-bl-md border border-[#2b2412] bg-[#14110a] text-ink"
        }`}
      >
        <div className={`flex flex-wrap items-center gap-2 text-[10px] font-bold ${own ? "text-black/55" : "text-ink/45"}`}>
          <span>
            {own
              ? (message.senderUsername ?? "Destek")
              : displayName(member?.nickname ?? thread.nickname, member?.username ?? thread.username)}
          </span>
          <span className="tabular-nums">{clockTime(message.createdAt)}</span>
        </div>
        <p className="mt-1 text-sm leading-relaxed break-words whitespace-pre-wrap">{message.body}</p>
      </div>
    </div>
  );
}

function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-line bg-[#100d07] shadow-[0_0_60px_rgba(212,175,55,0.16)]">
        <div className="flex items-center justify-between border-b border-[#221d0f] px-4 py-3">
          <h2 className="font-display text-base font-bold text-gold">{title}</h2>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-ink/60 hover:text-gold" aria-label="Kapat">
            <X size={17} />
          </button>
        </div>
        <div className="overflow-y-auto p-4">{children}</div>
      </div>
    </div>
  );
}

export function SupportWorkspace({ admin }: { admin: AdminSession }) {
  const toast = useToast();
  const [status, setStatus] = useState<TabKey>("active");
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim());
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [reply, setReply] = useState("");
  const [mode, setMode] = useState<ComposerMode>("reply");
  const [busy, setBusy] = useState<"send" | SupportStatus | null>(null);
  const [cannedOpen, setCannedOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const messagesRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  const params = new URLSearchParams({
    status,
    q,
    page: String(page),
    pageSize: String(PAGE_SIZE),
  });
  const list = useApi<SupportListResponse>(`/api/admin/support?${params}`, 5000);
  useRealtime("admin", "refresh", list.reload);
  const detail = useApi<SupportThreadDetail>(selectedId ? `/api/admin/support/${selectedId}` : null, 4000);
  useRealtime("admin", "refresh", detail.reload);

  const rows = list.data?.rows ?? [];
  const counts = list.data?.counts;
  const tabCount: Record<TabKey, number | null> = {
    open: counts?.open ?? null,
    active: counts ? counts.open + counts.answered : null,
    answered: counts?.answered ?? null,
    closed: counts?.closed ?? null,
  };
  const totalThreads = counts ? counts.open + counts.answered + counts.closed : null;

  const thread = detail.data && detail.data.thread.id === selectedId ? detail.data.thread : null;
  const messages = detail.data && detail.data.thread.id === selectedId ? detail.data.messages : [];
  const member = detail.data && detail.data.thread.id === selectedId ? (detail.data.member ?? null) : null;
  const messageCount = messages.length;

  useEffect(() => {
    if (selectedId !== null || !list.data || list.data.rows.length === 0 || list.loading) return;
    if (typeof window === "undefined" || !window.matchMedia("(min-width: 768px)").matches) return;
    setSelectedId(list.data.rows[0].id);
  }, [list.data, list.loading, selectedId]);

  useEffect(() => {
    const el = messagesRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messageCount, selectedId]);

  const shortcutActive = mode === "reply" && reply.startsWith("#");
  const shortcutQuery = shortcutActive ? searchKey(reply.slice(1).trim()) : "";
  const shortcutMatches = useMemo(
    () =>
      shortcutActive
        ? CANNED_REPLIES.filter(
            (item) =>
              !shortcutQuery ||
              searchKey(item.title).includes(shortcutQuery) ||
              searchKey(item.body).includes(shortcutQuery),
          )
        : [],
    [shortcutActive, shortcutQuery],
  );

  const replyDisabled = !thread || (mode === "reply" && thread.status === "closed");
  const sendDisabled = replyDisabled || busy !== null || reply.trim() === "";

  function changeTab(next: TabKey) {
    if (next === status) return;
    setStatus(next);
    setPage(1);
    setSelectedId(null);
    setReply("");
    setMode("reply");
  }

  function openThread(id: number) {
    setSelectedId(id);
    setReply("");
    setMode("reply");
    window.setTimeout(() => list.reload(), 900);
  }

  async function changeStatus(next: SupportStatus) {
    if (!selectedId || busy || !thread || thread.status === next) return;
    setBusy(next);
    try {
      await api(`/api/admin/support/${selectedId}`, { action: "status", status: next });
      toast.success(`Talep durumu "${SUPPORT_STATUS_LABELS[next]}" olarak güncellendi.`);
      detail.reload();
      list.reload();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function sendReply(event?: FormEvent) {
    event?.preventDefault();
    if (!selectedId || !thread || busy) return;
    const body = reply.trim();
    if (!body) {
      toast.info(mode === "note" ? "İç not yazın." : "Mesaj yazın.");
      return;
    }
    if (mode === "reply" && thread.status === "closed") {
      toast.error("Kapalı talebe yanıt yazılamaz. Önce durumu açın.");
      return;
    }
    setBusy("send");
    try {
      await api(`/api/admin/support/${selectedId}`, { action: "reply", body, internal: mode === "note" });
      setReply("");
      toast.success(mode === "note" ? "İç not eklendi." : "Yanıt üyeye gönderildi.");
      detail.reload();
      list.reload();
    } catch (error) {
      toast.error((error as Error).message);
      detail.reload();
    } finally {
      setBusy(null);
    }
  }

  function insertCanned(body: string) {
    if (!thread) return;
    setMode("reply");
    setReply(body);
    setCannedOpen(false);
    window.setTimeout(() => textareaRef.current?.focus(), 0);
  }

  function onComposerKeyDown(event: ReactKeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (shortcutActive && shortcutMatches.length > 0) {
      insertCanned(shortcutMatches[0].body);
      return;
    }
    void sendReply();
  }

  async function logout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await api("/api/auth/logout", {});
      window.location.href = "/";
    } catch (error) {
      toast.error((error as Error).message);
      setLoggingOut(false);
    }
  }

  const emptyListTitle = q || status !== "active" ? "Eşleşen destek sohbeti yok" : "Henüz destek sohbeti yok";
  const emptyListText =
    q || status !== "active"
      ? "Filtre veya arama ifadesini değiştirin."
      : "Üyeler destek talebi oluşturdukça burada listelenecek.";

  return (
    <div className="fixed inset-0 z-[80] flex flex-col overflow-hidden bg-[#080704] text-ink lg:flex-row">
      <aside className="hidden w-[250px] shrink-0 flex-col border-r border-[#2a2312] bg-[#0d0b07] lg:flex">
        <div className="flex items-center gap-3 border-b border-[#221d0f] px-4 py-4">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-gold text-black shadow-[0_0_24px_rgba(212,175,55,0.25)]">
            <Headset size={20} aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="font-display text-base font-bold text-gold">Destek Paneli</p>
            <p className="text-[10px] font-extrabold tracking-[0.18em] text-ink/40">WOLTTOMBALA</p>
          </div>
        </div>

        <div className="p-3">
          <div className="flex items-center gap-3 rounded-xl border border-[#2a2312] bg-black/40 px-3 py-2.5">
            <UserAvatar avatar={admin.avatar} size={36} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-ink">
                <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]" />
                Çevrimiçi
              </div>
              <p className="truncate text-[11px] text-ink/45">
                {displayName(admin.nickname, admin.username)} · Yönetici
              </p>
            </div>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 pb-3" aria-label="Destek menüsü">
          <p className="px-2 pt-2 pb-1.5 text-[10px] font-extrabold tracking-[0.16em] text-ink/35 uppercase">
            Destek Kutusu
          </p>
          <div className="space-y-1">
            {NAV_TABS.map(({ key, label, icon: Icon }) => {
              const active = status === key;
              const count = tabCount[key];
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => changeTab(key)}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-extrabold transition ${
                    active ? "bg-gold text-black" : "text-ink/70 hover:bg-gold/10 hover:text-gold"
                  }`}
                >
                  <Icon size={15} aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{label}</span>
                  {count !== null && (
                    <span
                      className={`rounded-full px-1.5 py-px text-[10px] font-black tabular-nums ${
                        active ? "bg-black/20" : "bg-white/10 text-ink/70"
                      }`}
                    >
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <p className="px-2 pt-4 pb-1.5 text-[10px] font-extrabold tracking-[0.16em] text-ink/35 uppercase">
            Araçlar
          </p>
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => setStatsOpen(true)}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-extrabold text-ink/70 transition hover:bg-gold/10 hover:text-gold"
            >
              <BarChart3 size={15} aria-hidden />
              İstatistikler
            </button>
            <button
              type="button"
              onClick={() => setCannedOpen(true)}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-extrabold text-ink/70 transition hover:bg-gold/10 hover:text-gold"
            >
              <MessageSquareText size={15} aria-hidden />
              Hazır Yanıtlar
            </button>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2">
            <div className="rounded-xl border border-[#2a2312] bg-black/35 p-3">
              <p className="text-[10px] font-bold text-ink/40">Bekleyen</p>
              <p className="mt-1 text-lg font-black text-gold tabular-nums">{counts?.open ?? "—"}</p>
            </div>
            <div className="rounded-xl border border-[#2a2312] bg-black/35 p-3">
              <p className="text-[10px] font-bold text-ink/40">Aktif</p>
              <p className="mt-1 text-lg font-black text-gold tabular-nums">
                {counts ? counts.open + counts.answered : "—"}
              </p>
            </div>
          </div>
        </nav>

        <div className="space-y-2 border-t border-[#221d0f] p-3">
          <div className="flex items-center justify-between gap-2 px-1 text-[10px] text-ink/40">
            <span className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              Yönetici oturumu
            </span>
            <span className="truncate font-bold text-gold">@{admin.username}</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Link
              href="/"
              className="flex h-9 items-center justify-center gap-1.5 rounded-lg border border-[#2a2312] text-[11px] font-extrabold text-ink/70 transition hover:border-gold/60 hover:text-gold"
            >
              <Globe size={13} aria-hidden />
              Siteye Dön
            </Link>
            <button
              type="button"
              onClick={() => void logout()}
              disabled={loggingOut}
              className="flex h-9 items-center justify-center gap-1.5 rounded-lg border border-[#2a2312] text-[11px] font-extrabold text-ink/70 transition hover:border-alert/70 hover:text-[#ff928b] disabled:opacity-50"
            >
              {loggingOut ? <Spinner size={13} /> : <LogOut size={13} aria-hidden />}
              Çıkış Yap
            </button>
          </div>
        </div>
      </aside>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#221d0f] bg-[#0d0b07] px-3 py-2 lg:hidden">
          <Link
            href="/admin"
            className="flex h-8 items-center gap-1.5 rounded-lg border border-[#2a2312] px-2.5 text-[11px] font-extrabold text-ink/70 hover:border-gold/60 hover:text-gold"
          >
            <LayoutDashboard size={14} aria-hidden />
            Panel
          </Link>
          <span className="flex items-center gap-1.5 font-display text-sm font-bold text-gold">
            <Headset size={15} aria-hidden />
            Destek Paneli
          </span>
          <Link
            href="/"
            className="flex h-8 items-center gap-1.5 rounded-lg border border-[#2a2312] px-2.5 text-[11px] font-extrabold text-ink/70 hover:border-gold/60 hover:text-gold"
          >
            <Globe size={14} aria-hidden />
            Site
          </Link>
        </div>

        <div className="flex min-h-0 min-w-0 flex-1">
          <section
            className={`min-h-0 w-full flex-col border-r border-[#221d0f] bg-[#0a0906] md:w-[310px] md:shrink-0 ${
              selectedId !== null ? "hidden md:flex" : "flex"
            }`}
            aria-label="Destek talepleri"
          >
            <div className="shrink-0 border-b border-[#221d0f] p-3">
              <label className="relative block">
                <Search
                  size={15}
                  className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink/40"
                  aria-hidden
                />
                <input
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setPage(1);
                  }}
                  placeholder="Chat ara..."
                  aria-label="Sohbet ara"
                  className="h-9 w-full rounded-lg border border-[#2a2312] bg-black/60 pr-8 pl-9 text-sm text-ink outline-none placeholder:text-ink/35 focus:border-gold/70"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearch("");
                      setPage(1);
                    }}
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-0.5 text-ink/40 hover:text-gold"
                    aria-label="Aramayı temizle"
                  >
                    <X size={14} />
                  </button>
                )}
              </label>
            </div>

            <div className="flex shrink-0 gap-1 overflow-x-auto border-b border-[#221d0f] px-2 py-2" role="tablist" aria-label="Talep filtresi">
              {TABS.map((tab) => {
                const active = status === tab.key;
                const count = tabCount[tab.key];
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => changeTab(tab.key)}
                    className={`flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-extrabold transition ${
                      active ? "bg-gold text-black" : "text-ink/55 hover:bg-gold/10 hover:text-gold"
                    }`}
                  >
                    {tab.label}
                    {count !== null && (
                      <span
                        className={`rounded-full px-1.5 py-px text-[10px] font-black tabular-nums ${
                          active ? "bg-black/20" : "bg-white/10"
                        }`}
                      >
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {list.error && <ErrorNote message={list.error} onRetry={list.reload} />}

            <div className="min-h-0 flex-1 overflow-y-auto">
              {!list.data ? (
                !list.error && <Loading label="Talepler yükleniyor…" />
              ) : rows.length === 0 ? (
                <EmptyState
                  icon={<Headset size={22} />}
                  title={emptyListTitle}
                  text={emptyListText}
                />
              ) : (
                <ul className={`divide-y divide-[#1f1a0d] ${list.loading ? "opacity-50" : ""}`}>
                  {rows.map((row) => {
                    const active = selectedId === row.id;
                    return (
                      <li key={row.id}>
                        <button
                          type="button"
                          onClick={() => openThread(row.id)}
                          aria-current={active ? "true" : undefined}
                          className={`flex w-full items-start gap-2.5 px-3 py-3 text-left transition ${
                            active ? "bg-gold/10" : "hover:bg-white/[0.03]"
                          }`}
                        >
                          <span className="relative shrink-0">
                            <UserAvatar avatar={row.avatar} size={38} />
                            {row.adminUnread > 0 && (
                              <span className="absolute -top-1 -right-1 grid h-4 min-w-4 place-items-center rounded-full bg-alert px-1 text-[9px] font-black text-white">
                                {row.adminUnread}
                              </span>
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-2">
                              <span className="truncate text-sm font-extrabold text-gold">
                                {displayName(row.nickname, row.username)}
                              </span>
                              <span className="ml-auto shrink-0 text-[10px] text-ink/40 tabular-nums">
                                {shortTime(row.lastMessageAt)}
                              </span>
                            </span>
                            <span className="mt-0.5 block truncate text-xs font-bold text-ink/65">{row.subject}</span>
                            <span className="mt-0.5 line-clamp-2 block text-[11px] leading-snug text-ink/45">
                              {row.lastMessage ?? "Henüz mesaj yok"}
                            </span>
                            <span className="mt-1.5 flex items-center gap-1.5">
                              <span
                                className={`inline-flex rounded-full border px-1.5 py-px text-[9px] font-extrabold ${STATUS_PILL[row.status]}`}
                              >
                                {SUPPORT_STATUS_LABELS[row.status]}
                              </span>
                              <span className="truncate text-[9px] text-ink/35">@{row.username}</span>
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {list.data && list.data.total > PAGE_SIZE && (
              <div className="flex shrink-0 items-center justify-between border-t border-[#221d0f] px-3 py-2 text-[11px] text-ink/50">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                  className="flex items-center gap-1 rounded px-1.5 py-1 font-bold hover:text-gold disabled:opacity-30"
                >
                  <ChevronLeft size={14} /> Önceki
                </button>
                <span className="tabular-nums">
                  {page} / {Math.ceil(list.data.total / PAGE_SIZE)}
                </span>
                <button
                  type="button"
                  disabled={page * PAGE_SIZE >= list.data.total}
                  onClick={() => setPage((current) => current + 1)}
                  className="flex items-center gap-1 rounded px-1.5 py-1 font-bold hover:text-gold disabled:opacity-30"
                >
                  Sonraki <ChevronRight size={14} />
                </button>
              </div>
            )}
          </section>

          <section
            className={`min-h-0 min-w-0 flex-1 flex-col bg-[#070603] ${
              selectedId !== null ? "flex" : "hidden md:flex"
            }`}
            aria-label="Sohbet"
          >
            {selectedId === null ? (
              <div className="flex flex-1 items-center justify-center">
                <EmptyState
                  icon={<Headset size={22} />}
                  title="Bir sohbet seçin"
                  text="Soldaki listeden bir talep seçtiğinizde yazışma ve yanıt alanı burada açılır."
                />
              </div>
            ) : (
              <>
                <header className="flex shrink-0 items-center gap-2.5 border-b border-[#221d0f] bg-[#0d0b07] px-3 py-2.5 sm:px-4">
                  <button
                    type="button"
                    onClick={() => setSelectedId(null)}
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-[#2a2312] text-ink/70 hover:border-gold/60 hover:text-gold md:hidden"
                    aria-label="Listeye dön"
                  >
                    <ArrowLeft size={16} />
                  </button>
                  <UserAvatar avatar={thread?.avatar} size={38} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h1 className="truncate text-sm font-extrabold text-gold sm:text-base">
                        {thread ? displayName(thread.nickname, thread.username) : "Sohbet"}
                      </h1>
                      {thread && (
                        <span
                          className={`hidden shrink-0 rounded-full border px-2 py-px text-[10px] font-extrabold sm:inline-flex ${STATUS_PILL[thread.status]}`}
                        >
                          {SUPPORT_STATUS_LABELS[thread.status]}
                        </span>
                      )}
                    </div>
                    {thread && (
                      <p className="truncate text-[11px] text-ink/45">
                        @{thread.username} · {thread.subject} · #{thread.id}
                      </p>
                    )}
                  </div>
                  {thread && (
                    <label className="relative shrink-0">
                      <span className="sr-only">Talep durumu</span>
                      <select
                        value={thread.status}
                        disabled={busy !== null}
                        onChange={(event) => void changeStatus(event.target.value as SupportStatus)}
                        className="h-8 rounded-lg border border-[#2a2312] bg-black/60 px-2 text-[11px] font-extrabold text-gold outline-none focus:border-gold/70 disabled:opacity-50"
                      >
                        {STATUSES.map((next) => (
                          <option key={next} value={next}>
                            {SUPPORT_STATUS_LABELS[next]}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      list.reload();
                      detail.reload();
                    }}
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-[#2a2312] text-ink/60 hover:border-gold/60 hover:text-gold"
                    aria-label="Yenile"
                    title="Yenile"
                  >
                    <RefreshCw size={15} className={detail.loading || list.loading ? "animate-spin" : ""} />
                  </button>
                  <Link
                    href="/admin"
                    className="hidden h-8 w-8 shrink-0 place-items-center rounded-lg border border-[#2a2312] text-ink/60 hover:border-gold/60 hover:text-gold sm:grid"
                    aria-label="Yönetim paneline dön"
                    title="Yönetim paneline dön"
                  >
                    <LayoutDashboard size={15} />
                  </Link>
                </header>

                {detail.error && <ErrorNote message={detail.error} onRetry={detail.reload} />}

                {!thread ? (
                  !detail.error && <Loading label="Sohbet yükleniyor…" />
                ) : (
                  <>
                    <div
                      ref={messagesRef}
                      className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-4 sm:px-5"
                    >
                      {messages.length === 0 && (
                        <p className="py-6 text-center text-sm text-ink/45">Bu talepte henüz mesaj yok.</p>
                      )}
                      {messages.map((message) => (
                        <MessageBubble key={message.id} message={message} member={member} thread={thread} />
                      ))}
                    </div>

                    <div className="shrink-0 border-t border-[#221d0f] bg-[#0d0b07] px-3 pt-2 pb-3 sm:px-4">
                      {shortcutActive && shortcutMatches.length > 0 && (
                        <div className="mb-2 overflow-hidden rounded-xl border border-gold/40 bg-[#100d07] shadow-xl">
                          <div className="border-b border-[#221d0f] px-3 py-1.5 text-[10px] font-extrabold tracking-wide text-ink/40 uppercase">
                            Hazır yanıtlar · Enter ile seç
                          </div>
                          <ul className="max-h-44 overflow-y-auto">
                            {shortcutMatches.slice(0, 6).map((item) => (
                              <li key={item.title}>
                                <button
                                  type="button"
                                  onMouseDown={(event) => event.preventDefault()}
                                  onClick={() => insertCanned(item.body)}
                                  className="block w-full px-3 py-2 text-left text-xs transition hover:bg-gold/10"
                                >
                                  <span className="font-extrabold text-gold">{item.title}</span>
                                  <span className="ml-2 text-ink/55">{item.body}</span>
                                </button>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      <div className="mb-2 flex w-fit items-center gap-1 rounded-lg bg-black/40 p-1">
                        <button
                          type="button"
                          onClick={() => setMode("reply")}
                          className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[11px] font-extrabold transition ${
                            mode === "reply" ? "bg-gold text-black" : "text-ink/55 hover:text-gold"
                          }`}
                        >
                          <MessageCircle size={13} aria-hidden />
                          Yanıt
                        </button>
                        <button
                          type="button"
                          onClick={() => setMode("note")}
                          className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[11px] font-extrabold transition ${
                            mode === "note" ? "bg-gold text-black" : "text-ink/55 hover:text-gold"
                          }`}
                        >
                          <StickyNote size={13} aria-hidden />
                          İç Not
                        </button>
                      </div>

                      <form onSubmit={sendReply}>
                        <div
                          className={`rounded-xl border bg-black/50 transition-colors ${
                            mode === "note"
                              ? "border-gold/45"
                              : "border-[#2a2312] focus-within:border-gold/60"
                          }`}
                        >
                          <textarea
                            ref={textareaRef}
                            value={reply}
                            onChange={(event) => setReply(event.target.value)}
                            onKeyDown={onComposerKeyDown}
                            disabled={replyDisabled}
                            maxLength={1000}
                            rows={2}
                            placeholder={
                              replyDisabled
                                ? "Talep kapatıldı. Yanıtlamak için durumu açın."
                                : mode === "note"
                                  ? "İç not yazın... (üyeye görünmez)"
                                  : "Mesajınızı yazın... (# ile kısayol, Shift+Enter alt satır)"
                            }
                            className="block max-h-40 min-h-[64px] w-full resize-none bg-transparent px-3 py-2.5 text-sm text-ink outline-none placeholder:text-ink/35 disabled:cursor-not-allowed disabled:opacity-55"
                            aria-label={mode === "note" ? "İç not" : "Yanıt mesajı"}
                          />
                          <div className="flex flex-wrap items-center gap-2 border-t border-[#221d0f] px-2.5 py-2">
                            <button
                              type="button"
                              onClick={() => setCannedOpen(true)}
                              className="flex h-8 items-center gap-1.5 rounded-lg border border-[#2a2312] px-2.5 text-[11px] font-bold text-ink/60 transition hover:border-gold/60 hover:text-gold"
                              title="Hazır yanıtlar"
                            >
                              <Zap size={13} aria-hidden />
                              Hazır Yanıt
                            </button>
                            <span className="hidden text-[10px] text-ink/35 sm:inline">
                              {mode === "note"
                                ? "İç notlar üyeye ve üye panelinde görünmez."
                                : "Enter gönderir · Shift+Enter alt satır açar."}
                            </span>
                            <span className="ml-auto text-[10px] text-ink/35 tabular-nums">{reply.length}/1000</span>
                            <button
                              type="submit"
                              disabled={sendDisabled}
                              className="flex h-9 items-center gap-1.5 rounded-lg bg-gold px-4 text-xs font-extrabold text-black transition hover:bg-[#e6c34e] disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              {busy === "send" ? (
                                <Spinner size={14} />
                              ) : mode === "note" ? (
                                <StickyNote size={14} aria-hidden />
                              ) : (
                                <Send size={14} aria-hidden />
                              )}
                              {mode === "note" ? "Not Ekle" : "Gönder"}
                            </button>
                          </div>
                        </div>
                      </form>
                    </div>
                  </>
                )}
              </>
            )}
          </section>

          <aside
            className="hidden w-[260px] shrink-0 flex-col overflow-y-auto border-l border-[#221d0f] bg-[#0c0a06] xl:flex"
            aria-label="Kullanıcı bilgileri"
          >
            <div className="shrink-0 border-b border-[#221d0f] px-4 py-3">
              <h2 className="text-[10px] font-extrabold tracking-[0.18em] text-ink/40 uppercase">
                Kullanıcı Bilgileri
              </h2>
            </div>

            {!thread ? (
              <div className="p-4">
                <EmptyState
                  icon={<Shield size={20} />}
                  title="Kullanıcı seçilmedi"
                  text="Bir sohbet seçtiğinizde üye bilgileri burada görünür."
                />
              </div>
            ) : (!member && detail.loading ? (
              <Loading label="Bilgiler yükleniyor…" />
            ) : (
              <div className="space-y-4 p-4">
                <div className="flex flex-col items-center text-center">
                  <UserAvatar
                    avatar={member?.avatar ?? thread.avatar}
                    size={84}
                    className="border-2 border-gold/60 shadow-[0_0_30px_rgba(212,175,55,0.18)]"
                  />
                  <p className="mt-2.5 font-display text-base font-bold text-gold">
                    {displayName(member?.nickname ?? thread.nickname, member?.username ?? thread.username)}
                  </p>
                  <p className="text-xs text-ink/45">@{member?.username ?? thread.username}</p>
                  <div className="mt-2 flex flex-wrap justify-center gap-1.5">
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${
                        member?.status === "suspended"
                          ? "border-alert/50 bg-alert/15 text-[#ff928b]"
                          : "border-emerald-400/40 bg-emerald-400/10 text-emerald-200"
                      }`}
                    >
                      {member?.status === "suspended" ? "Dondurulmuş" : "Aktif Üye"}
                    </span>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${STATUS_PILL[thread.status]}`}
                    >
                      {SUPPORT_STATUS_LABELS[thread.status]}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-xl border border-[#2a2312] bg-black/35 px-3 py-2">
                    <p className="text-[9px] font-extrabold tracking-wide text-ink/35 uppercase">Kredi</p>
                    <p className="mt-1 flex items-center gap-1 text-sm font-extrabold text-gold">
                      <Wallet size={13} aria-hidden />
                      {member ? formatNumber(member.balance) : "—"}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#2a2312] bg-black/35 px-3 py-2">
                    <p className="text-[9px] font-extrabold tracking-wide text-ink/35 uppercase">Üyelik</p>
                    <p className="mt-1 text-xs font-bold text-ink/80">
                      {member ? formatDateTime(member.createdAt).split(" ")[0] : "—"}
                    </p>
                  </div>
                </div>

                <div>
                  <h3 className="mb-2 text-[10px] font-extrabold tracking-[0.16em] text-ink/35 uppercase">Hesap</h3>
                  <dl className="space-y-2.5 text-xs">
                    <InfoRow label="Ad Soyad" value={member?.fullName ?? "—"} />
                    <InfoRow label="E-posta" value={member?.email ?? "—"} />
                    <InfoRow label="Telefon" value={member ? formatPhone(member.phone) : "—"} />
                    <InfoRow
                      label="Son Giriş"
                      value={member?.lastLoginAt ? formatDateTime(member.lastLoginAt) : "—"}
                    />
                  </dl>
                </div>

                <div>
                  <h3 className="mb-2 text-[10px] font-extrabold tracking-[0.16em] text-ink/35 uppercase">Talep</h3>
                  <dl className="space-y-2.5 text-xs">
                    <InfoRow label="Konu" value={thread.subject} />
                    <InfoRow label="Talep No" value={`#${thread.id}`} />
                    <InfoRow label="Durum" value={SUPPORT_STATUS_LABELS[thread.status]} />
                    <InfoRow label="Oluşturma" value={formatDateTime(thread.createdAt)} />
                    <InfoRow label="Son Mesaj" value={formatDateTime(thread.lastMessageAt)} />
                  </dl>
                </div>

                <div className="flex items-start gap-2 rounded-xl border border-[#2a2312] bg-black/30 p-3 text-[11px] leading-relaxed text-ink/45">
                  <Shield size={14} className="mt-0.5 shrink-0 text-gold/70" aria-hidden />
                  Bu bilgiler yalnızca yetkili yöneticilere gösterilir.
                </div>
              </div>
            ))}
          </aside>
        </div>
      </div>

      {cannedOpen && (
        <Sheet title="Hazır Yanıtlar" onClose={() => setCannedOpen(false)}>
          <p className="mb-3 text-xs text-ink/50">
            {thread
              ? "Bir şablon seçtiğinizde yanıt alanına eklenir; göndermeden önce düzenleyebilirsiniz. Yanıt alanına # yazarak da hızlıca seçebilirsiniz."
              : "Şablonu kullanmak için önce listeden bir sohbet seçin."}
          </p>
          <ul className="space-y-2">
            {CANNED_REPLIES.map((item) => (
              <li key={item.title}>
                <button
                  type="button"
                  disabled={!thread}
                  onClick={() => insertCanned(item.body)}
                  className="w-full rounded-xl border border-[#2a2312] bg-black/35 p-3 text-left transition hover:border-gold/60 hover:bg-gold/[0.06] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-gold">{item.title}</span>
                    <span className="text-[10px] text-ink/35">Ekle</span>
                  </span>
                  <span className="mt-1 block text-xs leading-relaxed text-ink/65">{item.body}</span>
                </button>
              </li>
            ))}
          </ul>
        </Sheet>
      )}

      {statsOpen && (
        <Sheet title="İstatistikler" onClose={() => setStatsOpen(false)}>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {[
              { label: "Bekleyen", value: counts?.open },
              { label: "Aktif", value: counts ? counts.open + counts.answered : undefined },
              { label: "Cevaplanan", value: counts?.answered },
              { label: "Arşiv", value: counts?.closed },
              { label: "Toplam Talep", value: totalThreads ?? undefined },
              { label: "Okunmamış", value: list.data?.unread },
            ].map((item) => (
              <div key={item.label} className="rounded-xl border border-[#2a2312] bg-black/35 p-3">
                <p className="text-[10px] font-bold text-ink/40">{item.label}</p>
                <p className="mt-1 text-lg font-black text-gold tabular-nums">{item.value ?? "—"}</p>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs leading-relaxed text-ink/45">
            Sayaçlar canlı destek taleplerinin güncel durumlarını ve yönetici tarafından okunmamış mesaj sayısını gösterir.
          </p>
        </Sheet>
      )}
    </div>
  );
}
