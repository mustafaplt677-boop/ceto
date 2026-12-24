"use client";

import { MessageCircle, Send } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRealtime } from "@/components/useRealtime";
import { Spinner } from "@/components/ui";
import { api } from "@/lib/client";
import type { ChatMessageRow, ChatResponse, SessionUser } from "@/lib/types";

const MAX_MESSAGES = 80;
const MAX_BODY = 300;
const POLL_MS = 5_000;

function clockLabel(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
}

/** Member-only live chat shown in the game sidebar. Guests never render it, and the API rejects them too. */
export function ChatPanel({ me }: { me: SessionUser }) {
  const [messages, setMessages] = useState<ChatMessageRow[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const lastId = useRef(0);
  const inFlight = useRef(false);
  const listRef = useRef<HTMLDivElement>(null);

  const append = useCallback((items: ChatMessageRow[]) => {
    if (!items.length) return;
    setMessages((previous) => {
      const seen = new Set(previous.map((message) => message.id));
      const next = [...previous, ...items.filter((message) => !seen.has(message.id))].sort((a, b) => a.id - b.id);
      return next.length > MAX_MESSAGES ? next.slice(next.length - MAX_MESSAGES) : next;
    });
  }, []);

  const load = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    const after = lastId.current;
    try {
      const data = await api<ChatResponse>(after > 0 ? `/api/chat?after=${after}` : "/api/chat");
      if (data.messages.length) {
        append(data.messages);
        const newest = data.messages[data.messages.length - 1].id;
        if (newest > lastId.current) lastId.current = newest;
      } else if (after === 0) {
        setMessages([]);
      }
      if (data.latestId > lastId.current) lastId.current = data.latestId;
      setError("");
    } catch (err) {
      if (after === 0) setError((err as Error).message || "Sohbet yüklenemedi.");
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  }, [append]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      if (!document.hidden) void load();
    }, POLL_MS);
    const onVisible = () => {
      if (!document.hidden) void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  useRealtime("chat", "refresh", load);

  useEffect(() => {
    const node = listRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages]);

  async function send() {
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      const data = await api<{ message: ChatMessageRow }>("/api/chat", { body });
      append([data.message]);
      setDraft("");
      setError("");
      void load();
    } catch (err) {
      setError((err as Error).message || "Mesaj gönderilemedi.");
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="panel p-4" aria-label="Üye sohbeti">
      <h2 className="eyebrow flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5">
          <MessageCircle size={13} aria-hidden /> Sohbet
        </span>
        <span className="text-[10px] font-bold normal-case tracking-normal text-ink/45">Üyelere özel</span>
      </h2>

      <div
        ref={listRef}
        className="mt-2 h-56 space-y-1.5 overflow-y-auto rounded-md border border-line/60 bg-black/60 p-2"
        aria-live="polite"
      >
        {loading ? (
          <p className="pt-16 text-center text-xs text-ink/50">Sohbet yükleniyor…</p>
        ) : messages.length === 0 ? (
          <p className="pt-16 text-center text-xs text-ink/50">Henüz mesaj yok. İlk mesajı siz yazın.</p>
        ) : (
          <ul className="space-y-1.5">
            {messages.map((message) => {
              const mine = message.userId === me.id;
              return (
                <li key={message.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                  <div
                    className={`max-w-[88%] rounded-lg border px-2.5 py-1.5 text-[12.5px] leading-snug ${
                      mine ? "border-gold/50 bg-gold/15 text-ink" : "border-line/70 bg-panel text-ink/90"
                    }`}
                  >
                    <div className="mb-0.5 flex items-center justify-between gap-2 text-[10px]">
                      <span className="truncate font-extrabold text-gold">{mine ? "Siz" : message.username}</span>
                      <span className="shrink-0 tabular-nums text-ink/45">{clockLabel(message.createdAt)}</span>
                    </div>
                    <p className="whitespace-pre-wrap break-words">{message.body}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <form
        className="mt-2 flex items-end gap-1.5"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <textarea
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void send();
            }
          }}
          rows={2}
          maxLength={MAX_BODY}
          placeholder="Mesaj yaz…"
          aria-label="Sohbet mesajı"
          className="field h-auto min-h-[42px] flex-1 resize-none py-2 text-[13px]"
        />
        <button
          type="submit"
          className="btn btn-gold btn-sm !h-[42px] !w-[42px] shrink-0 !px-0"
          disabled={sending || !draft.trim()}
          aria-label="Mesajı gönder"
          title="Gönder"
        >
          {sending ? <Spinner size={14} /> : <Send size={14} aria-hidden />}
        </button>
      </form>
      <div className="mt-1 flex items-start justify-between gap-2 text-[10px] text-ink/45">
        <span className={error ? "text-[#ffb3ae]" : ""}>{error || "Enter ile gönder · Shift+Enter yeni satır"}</span>
        <span className="shrink-0 tabular-nums">
          {draft.length}/{MAX_BODY}
        </span>
      </div>
    </section>
  );
}
