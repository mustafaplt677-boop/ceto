"use client";

import { ArrowLeft, Headset, Plus, Send, XCircle } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useToast } from "@/components/providers";
import { Badge, ErrorNote, Loading, Modal, Spinner } from "@/components/ui";
import { api } from "@/lib/client";
import { SUPPORT_STATUS_LABELS, type SupportStatus } from "@/lib/constants";
import { formatDateTime } from "@/lib/format";
import type { MemberSupportData, SupportThreadDetail } from "@/lib/types";

function statusTone(status: SupportStatus) {
  if (status === "answered") return "gold" as const;
  if (status === "closed") return "muted" as const;
  return "gold" as const;
}

/** Two-way support chat for members: create tickets, follow replies, close threads. */
export function SupportModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const [data, setData] = useState<MemberSupportData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [subject, setSubject] = useState("");
  const [firstMessage, setFirstMessage] = useState("");
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const next = await api<MemberSupportData>("/api/support");
      setData(next);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setFormError(null);
    load().finally(() => setLoading(false));
    const timer = window.setInterval(() => {
      void load();
    }, 4_000);
    return () => window.clearInterval(timer);
  }, [open, load]);

  useEffect(() => {
    if (open && activeId !== null) endRef.current?.scrollIntoView({ block: "end" });
  }, [open, activeId, data]);

  useEffect(() => {
    if (!open) {
      setActiveId(null);
      setShowNew(false);
      setReply("");
      setFormError(null);
    }
  }, [open]);

  async function createThread(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    if (subject.trim().length < 3) {
      setFormError("Konu en az 3 karakter olmalı.");
      return;
    }
    if (!firstMessage.trim()) {
      setFormError("Mesaj yazın.");
      return;
    }
    setBusy(true);
    try {
      const { threadId } = await api<{ threadId: number }>("/api/support", {
        action: "create",
        subject: subject.trim(),
        message: firstMessage.trim(),
      });
      setSubject("");
      setFirstMessage("");
      setShowNew(false);
      setActiveId(threadId);
      await load();
      toast.success("Destek talebiniz oluşturuldu.");
    } catch (e) {
      setFormError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function sendReply(event: FormEvent) {
    event.preventDefault();
    if (activeId === null || !reply.trim() || busy) return;
    setBusy(true);
    try {
      await api("/api/support", { action: "message", threadId: activeId, body: reply.trim() });
      setReply("");
      await load();
    } catch (e) {
      toast.error((e as Error).message);
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function closeThread(threadId: number) {
    setBusy(true);
    try {
      await api("/api/support", { action: "close", threadId });
      toast.success("Destek talebi kapatıldı.");
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const threads = data?.threads ?? [];
  const active: SupportThreadDetail | null = activeId !== null ? (threads.find((t) => t.thread.id === activeId) ?? null) : null;

  return (
    <Modal open={open} onClose={onClose} title="Canlı Destek" wide>
      {error && <ErrorNote message={error} onRetry={() => void load()} />}
      {loading && !data ? (
        <Loading label="Destek talepleri yükleniyor…" />
      ) : activeId !== null ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => {
                setActiveId(null);
                void load();
              }}
            >
              <ArrowLeft size={14} /> Talepler
            </button>
            {active && (
              <>
                <span className="min-w-0 flex-1 truncate text-sm font-extrabold text-gold">{active.thread.subject}</span>
                <Badge tone={statusTone(active.thread.status)}>{SUPPORT_STATUS_LABELS[active.thread.status]}</Badge>
              </>
            )}
          </div>

          {!active ? (
            <Loading label="Talep yükleniyor…" />
          ) : (
            <>
              <div className="flex max-h-[46vh] min-h-48 flex-col gap-2 overflow-y-auto rounded-md border border-line bg-black p-3">
                {active.messages.map((message) => {
                  const mine = message.senderRole === "member";
                  return (
                    <div
                      key={message.id}
                      className={`max-w-[85%] rounded-lg px-3 py-2 text-sm ${
                        mine ? "ml-auto bg-gold text-black" : "mr-auto border border-line bg-panel text-ink"
                      }`}
                    >
                      <div className={`mb-0.5 flex items-center gap-2 text-[10px] font-bold uppercase ${mine ? "text-black/60" : "text-ink/50"}`}>
                        <span>{mine ? "Siz" : (message.senderUsername ?? "Destek")}</span>
                        <span>{formatDateTime(message.createdAt, true)}</span>
                      </div>
                      <p className="break-words whitespace-pre-wrap">{message.body}</p>
                    </div>
                  );
                })}
                <div ref={endRef} />
              </div>

              <div className="flex justify-between gap-2">
                <span className="text-xs text-ink/55">Oluşturulma: {formatDateTime(active.thread.createdAt, true)}</span>
                {active.thread.status !== "closed" && (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm !text-[#ff928b]"
                    onClick={() => void closeThread(active.thread.id)}
                    disabled={busy}
                  >
                    <XCircle size={13} /> Talebi Kapat
                  </button>
                )}
              </div>

              {active.thread.status === "closed" ? (
                <div className="rounded-md border border-line bg-black px-3 py-3 text-sm text-ink/65">
                  Bu destek talebi kapatıldı. Yeni bir talep oluşturabilirsiniz.
                  <button
                    type="button"
                    className="btn btn-gold btn-sm mt-2 w-full"
                    onClick={() => {
                      setActiveId(null);
                      setShowNew(true);
                    }}
                  >
                    <Plus size={14} /> Yeni Talep Oluştur
                  </button>
                </div>
              ) : (
                <form onSubmit={sendReply} className="flex items-end gap-2">
                  <textarea
                    className="field min-h-11 flex-1 resize-none"
                    rows={2}
                    maxLength={1000}
                    placeholder="Yanıtınızı yazın…"
                    value={reply}
                    onChange={(e) => setReply(e.target.value)}
                  />
                  <button type="submit" className="btn btn-gold" disabled={busy || !reply.trim()}>
                    {busy ? <Spinner size={14} /> : <Send size={14} />}
                    Gönder
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="eyebrow flex items-center gap-1.5">
              <Headset size={13} /> Taleplerim ({threads.length})
            </h3>
            <button type="button" className="btn btn-gold btn-sm" onClick={() => setShowNew((v) => !v)}>
              <Plus size={14} /> Yeni Talep
            </button>
          </div>

          {showNew && (
            <form onSubmit={createThread} className="rounded-md border border-line p-3">
              <label className="block">
                <span className="field-label">Konu</span>
                <input
                  className="field"
                  maxLength={100}
                  placeholder="Örn. Kredi yükleme hakkında"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                />
              </label>
              <label className="mt-2 block">
                <span className="field-label">Mesajınız</span>
                <textarea
                  className="field min-h-24 resize-y"
                  maxLength={1000}
                  placeholder="Sorunuzu veya talebinizi yazın…"
                  value={firstMessage}
                  onChange={(e) => setFirstMessage(e.target.value)}
                />
              </label>
              {formError && (
                <p role="alert" className="mt-2 text-sm font-semibold text-[#ff928b]">
                  {formError}
                </p>
              )}
              <div className="mt-3 flex gap-2">
                <button type="submit" className="btn btn-gold flex-1" disabled={busy}>
                  {busy ? <Spinner size={14} /> : <Send size={14} />}
                  Talebi Gönder
                </button>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => {
                    setShowNew(false);
                    setFormError(null);
                  }}
                  disabled={busy}
                >
                  Vazgeç
                </button>
              </div>
            </form>
          )}

          {threads.length === 0 && !showNew ? (
            <div className="rounded-md border border-line bg-black px-4 py-6 text-center text-sm text-ink/60">
              Henüz destek talebiniz yok. Bir sorunuz olduğunda “Yeni Talep” ile bize yazabilirsiniz.
            </div>
          ) : (
            <ul className="space-y-2">
              {threads.map(({ thread }) => (
                <li key={thread.id}>
                  <button
                    type="button"
                    className="w-full rounded-md border border-line bg-black px-3 py-2.5 text-left hover:border-gold/60"
                    onClick={() => {
                      setShowNew(false);
                      setActiveId(thread.id);
                      void load();
                    }}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-sm font-extrabold text-gold">{thread.subject}</span>
                      {thread.userUnread > 0 && <Badge tone="alert">{thread.userUnread} yeni</Badge>}
                      <Badge tone={statusTone(thread.status)}>{SUPPORT_STATUS_LABELS[thread.status]}</Badge>
                    </div>
                    {thread.lastMessage && <p className="mt-1 truncate text-xs text-ink/60">{thread.lastMessage}</p>}
                    <p className="mt-1 text-[11px] text-ink/45">
                      #{thread.id} · {formatDateTime(thread.lastMessageAt, true)}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Modal>
  );
}
