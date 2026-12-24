"use client";

import { ArrowLeft, Headset, Search, Send } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { PageHeader, useApi, useDebounced } from "@/components/admin/common";
import { useToast } from "@/components/providers";
import { Badge, EmptyState, ErrorNote, Loading, Pagination, Spinner } from "@/components/ui";
import { useRealtime } from "@/components/useRealtime";
import { api } from "@/lib/client";
import { SUPPORT_STATUS_LABELS, type SupportStatus } from "@/lib/constants";
import { formatDateTime } from "@/lib/format";
import type { SupportListResponse, SupportThreadDetail } from "@/lib/types";

const TABS: { key: "" | SupportStatus; label: string }[] = [
  { key: "", label: "Tümü" },
  { key: "open", label: SUPPORT_STATUS_LABELS.open },
  { key: "answered", label: SUPPORT_STATUS_LABELS.answered },
  { key: "closed", label: SUPPORT_STATUS_LABELS.closed },
];

const STATUSES: SupportStatus[] = ["open", "answered", "closed"];

function statusTone(status: SupportStatus) {
  return status === "closed" ? ("muted" as const) : ("gold" as const);
}

export default function SupportPage() {
  const toast = useToast();
  const [status, setStatus] = useState<"" | SupportStatus>("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const q = useDebounced(search.trim());

  const params = new URLSearchParams({ status, q, page: String(page), pageSize: String(pageSize) });
  const list = useApi<SupportListResponse>(`/api/admin/support?${params}`, 5000);
  useRealtime("admin", "refresh", list.reload);

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const detail = useApi<SupportThreadDetail>(selectedId ? `/api/admin/support/${selectedId}` : null, 4000);
  useRealtime("admin", "refresh", detail.reload);

  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState<"reply" | SupportStatus | null>(null);
  const messagesRef = useRef<HTMLDivElement>(null);

  const thread = detail.data && detail.data.thread.id === selectedId ? detail.data.thread : null;
  const messages = detail.data && detail.data.thread.id === selectedId ? detail.data.messages : [];
  const messageCount = messages.length;

  useEffect(() => {
    const el = messagesRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messageCount, selectedId]);

  function openThread(id: number) {
    setSelectedId(id);
    setReply("");
    window.setTimeout(() => list.reload(), 700);
  }

  async function sendReply(event: FormEvent) {
    event.preventDefault();
    if (!selectedId || busy) return;
    const body = reply.trim();
    if (!body) {
      toast.error("Mesaj yazın.");
      return;
    }
    setBusy("reply");
    try {
      await api(`/api/admin/support/${selectedId}`, { action: "reply", body });
      setReply("");
      toast.success("Yanıt üyeye gönderildi.");
      detail.reload();
      list.reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function changeStatus(next: SupportStatus) {
    if (!selectedId || busy || !thread || thread.status === next) return;
    setBusy(next);
    try {
      await api(`/api/admin/support/${selectedId}`, { action: "status", status: next });
      toast.success(`Talep durumu "${SUPPORT_STATUS_LABELS[next]}" olarak güncellendi.`);
      detail.reload();
      list.reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const counts = list.data?.counts;
  const totalCount = counts ? counts.open + counts.answered + counts.closed : null;
  const tabCount = (key: "" | SupportStatus) => (key === "" ? totalCount : (counts?.[key] ?? null));
  const filtered = q !== "";

  return (
    <>
      <PageHeader
        title="Canlı Destek"
        description="Üyelerin destek talepleri. Talepleri yanıtlayın, durumlarını yönetin; mesajlar üye ekranına anında yansır."
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)] lg:items-start">
        <div className="panel overflow-hidden">
          <div className="space-y-2 border-b border-line p-3">
            <div className="flex flex-wrap gap-1" role="tablist" aria-label="Talep durumu">
              {TABS.map((tab) => {
                const active = status === tab.key;
                const count = tabCount(tab.key);
                return (
                  <button
                    key={tab.key || "all"}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setStatus(tab.key);
                      setPage(1);
                    }}
                    className={`btn btn-sm ${active ? "btn-gold" : "btn-outline"}`}
                  >
                    {tab.label}
                    {count !== null && (
                      <span className={`rounded-full px-1.5 text-[10px] font-black ${active ? "bg-black/20" : "bg-line/60"}`}>{count}</span>
                    )}
                  </button>
                );
              })}
            </div>
            <label className="relative block">
              <Search size={15} className="absolute top-1/2 left-3 -translate-y-1/2 text-ink/50" aria-hidden />
              <input
                className="field !pl-9"
                aria-label="Destek talebi ara"
                placeholder="Konu veya kullanıcı adı ara…"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
              />
            </label>
          </div>

          {list.error && <ErrorNote message={list.error} onRetry={list.reload} />}

          {!list.data ? (
            !list.error && <Loading label="Talepler yükleniyor…" />
          ) : list.data.rows.length === 0 ? (
            <EmptyState
              icon={<Headset size={22} />}
              title={filtered || status ? "Eşleşen destek talebi yok" : "Henüz destek talebi yok"}
              text={filtered || status ? "Filtre veya arama ifadesini değiştirin." : "Üyeler destek talebi oluşturdukça burada listelenecek."}
            />
          ) : (
            <ul className={`divide-y divide-line/50 ${list.loading ? "opacity-50" : ""}`}>
              {list.data.rows.map((row) => {
                const active = selectedId === row.id;
                return (
                  <li key={row.id}>
                    <button
                      type="button"
                      onClick={() => openThread(row.id)}
                      aria-current={active ? "true" : undefined}
                      className={`block w-full px-3 py-2.5 text-left transition-colors ${active ? "bg-gold/10" : "hover:bg-white/[0.03]"}`}
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="min-w-0 flex-1 truncate text-sm font-extrabold text-gold">{row.subject}</span>
                        {row.adminUnread > 0 && <Badge tone="alert">{row.adminUnread} yeni</Badge>}
                        <Badge tone={statusTone(row.status)}>{SUPPORT_STATUS_LABELS[row.status]}</Badge>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-ink/55">
                        <span className="font-bold">{row.username}</span>
                        <span className="tabular-nums">{formatDateTime(row.lastMessageAt)}</span>
                      </div>
                      {row.lastMessage && <p className="mt-1 line-clamp-2 text-xs text-ink/65">{row.lastMessage}</p>}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {list.data && (
            <Pagination
              page={page}
              pageSize={pageSize}
              total={list.data.total}
              onPage={setPage}
              onPageSize={(size) => {
                setPageSize(size);
                setPage(1);
              }}
            />
          )}
        </div>

        <div className="panel flex min-h-[420px] flex-col overflow-hidden">
          {selectedId === null ? (
            <div className="flex flex-1 items-center justify-center">
              <EmptyState
                icon={<Headset size={22} />}
                title="Bir destek talebi seçin"
                text="Soldaki listeden talep seçtiğinizde yazışma ve yanıt alanı burada açılır."
              />
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2.5">
                <button
                  type="button"
                  className="btn btn-outline btn-sm !px-2 lg:hidden"
                  aria-label="Listeye dön"
                  onClick={() => setSelectedId(null)}
                >
                  <ArrowLeft size={14} />
                </button>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate font-extrabold text-gold">{thread ? thread.subject : "Destek Talebi"}</span>
                    {thread && <Badge tone={statusTone(thread.status)}>{SUPPORT_STATUS_LABELS[thread.status]}</Badge>}
                  </div>
                  {thread && (
                    <div className="text-[11px] text-ink/55">
                      {thread.username} · Talep #{thread.id} · {formatDateTime(thread.createdAt, true)}
                    </div>
                  )}
                </div>
                {thread && (
                  <div className="flex flex-wrap items-center gap-1">
                    {STATUSES.map((next) => (
                      <button
                        key={next}
                        type="button"
                        className={`btn btn-sm ${thread.status === next ? "btn-gold" : "btn-outline"}`}
                        disabled={busy !== null || thread.status === next}
                        onClick={() => void changeStatus(next)}
                      >
                        {busy === next && <Spinner size={12} />}
                        {SUPPORT_STATUS_LABELS[next]}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {detail.error && <ErrorNote message={detail.error} onRetry={detail.reload} />}

              {!thread ? (
                !detail.error && <Loading label="Talep yükleniyor…" />
              ) : (
                <>
                  <div ref={messagesRef} className="max-h-[55vh] min-h-64 flex-1 space-y-3 overflow-y-auto p-4">
                    {messages.length === 0 && <p className="text-center text-sm text-ink/50">Bu talepte henüz mesaj yok.</p>}
                    {messages.map((message) => (
                      <div key={message.id} className={message.senderRole === "admin" ? "flex justify-end" : "flex justify-start"}>
                        <div
                          className={`max-w-[85%] rounded-lg border px-3 py-2 ${
                            message.senderRole === "admin" ? "border-gold/50 bg-gold/10" : "border-line bg-black"
                          }`}
                        >
                          <div className="flex items-center gap-2 text-[11px] text-ink/55">
                            <span className="font-bold text-gold">{message.senderUsername ?? (message.senderRole === "admin" ? "Destek" : "Üye")}</span>
                            <span className="tabular-nums">{formatDateTime(message.createdAt, true)}</span>
                          </div>
                          <p className="mt-0.5 text-sm break-words whitespace-pre-wrap text-ink/90">{message.body}</p>
                        </div>
                      </div>
                    ))}
                  </div>

                  <form onSubmit={sendReply} className="space-y-2 border-t border-line p-3">
                    <textarea
                      className="field min-h-20 resize-y"
                      maxLength={1000}
                      placeholder={thread.status === "closed" ? "Talep kapatıldı. Yanıt yazmak için durumu açık yapın." : "Yanıtınızı yazın…"}
                      value={reply}
                      disabled={thread.status === "closed" || busy !== null}
                      onChange={(e) => setReply(e.target.value)}
                      aria-label="Yanıt mesajı"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] text-ink/50">
                        {thread.status === "closed"
                          ? "Kapalı talebe yanıt yazılamaz; üstteki durum düğmeleriyle yeniden açabilirsiniz."
                          : "Yanıt gönderildiğinde talep otomatik olarak “Cevaplandı” durumuna geçer ve üyeye bildirim sayacı eklenir."}
                      </span>
                      <button
                        type="submit"
                        className="btn btn-gold btn-sm"
                        disabled={thread.status === "closed" || busy !== null || reply.trim() === ""}
                      >
                        {busy === "reply" ? <Spinner size={13} /> : <Send size={13} />}
                        Yanıt Gönder
                      </button>
                    </div>
                  </form>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </>
  );
}
