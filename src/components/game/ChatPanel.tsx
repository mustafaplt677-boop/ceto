"use client";

import { Check, ChevronDown, MessageCircle, Plus, Send, Star, Users, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRealtime } from "@/components/useRealtime";
import { UserAvatar } from "@/components/UserAvatar";
import { Spinner } from "@/components/ui";
import { displayName } from "@/lib/avatars";
import { api } from "@/lib/client";
import type {
  ChatAudience,
  ChatContacts,
  ChatGroupOption,
  ChatMessageRow,
  ChatResponse,
  ChatUserOption,
  SessionUser,
} from "@/lib/types";

const MAX_MESSAGES = 80;
const MAX_BODY = 300;
const MAX_RECIPIENTS = 50;
const MAX_GROUP_MEMBERS = 30;
const POLL_MS = 5_000;
const CONTACTS_POLL_MS = 20_000;

function clockLabel(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
}

function audienceLabel(message: ChatMessageRow) {
  if (message.audience === "group") return message.groupName ? `Grup · ${message.groupName}` : "Grup";
  if (message.audience === "direct") {
    return message.recipients.length ? `Özel · ${message.recipients.join(", ")}` : "Özel";
  }
  return "Genel";
}

/** Member-only live chat shown in the game sidebar. Guests never render it, and the API rejects them too. */
export function ChatPanel({ me }: { me: SessionUser }) {
  const [messages, setMessages] = useState<ChatMessageRow[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [setupRequired, setSetupRequired] = useState(false);

  const [contacts, setContacts] = useState<ChatContacts>({ users: [], groups: [] });
  const [contactsLoading, setContactsLoading] = useState(true);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [mode, setMode] = useState<ChatAudience>("all");
  const [selectedUserIds, setSelectedUserIds] = useState<number[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<number | null>(null);
  const [favoriteBusyId, setFavoriteBusyId] = useState<number | null>(null);
  const [groupFormOpen, setGroupFormOpen] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [groupMemberIds, setGroupMemberIds] = useState<number[]>([]);
  const [groupSaving, setGroupSaving] = useState(false);

  const lastId = useRef(0);
  const inFlight = useRef(false);
  const contactsInFlight = useRef(false);
  const listRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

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
      if (data.setupRequired) {
        setSetupRequired(true);
        setMessages([]);
        setError("");
        return;
      }
      setSetupRequired(false);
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

  const loadContacts = useCallback(async () => {
    if (contactsInFlight.current) return;
    contactsInFlight.current = true;
    try {
      const data = await api<ChatContacts>("/api/chat/contacts");
      if (data.setupRequired) setSetupRequired(true);
      setContacts({ users: data.users ?? [], groups: data.groups ?? [] });
    } catch {
      // Keep the previous contact list; the next poll retries.
    } finally {
      contactsInFlight.current = false;
      setContactsLoading(false);
    }
  }, []);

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

  useEffect(() => {
    void loadContacts();
    const timer = window.setInterval(() => {
      if (!document.hidden) void loadContacts();
    }, CONTACTS_POLL_MS);
    const onVisible = () => {
      if (!document.hidden) void loadContacts();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [loadContacts]);

  const refreshAll = useCallback(() => {
    void load();
    void loadContacts();
  }, [load, loadContacts]);
  useRealtime("chat", "refresh", refreshAll);

  useEffect(() => {
    const node = listRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages]);

  useEffect(() => {
    if (!dropdownOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) setDropdownOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [dropdownOpen]);

  useEffect(() => {
    if (contactsLoading) return;
    if (selectedGroupId !== null && !contacts.groups.some((group) => group.id === selectedGroupId)) {
      setSelectedGroupId(null);
      setMode((current) => (current === "group" ? "all" : current));
    }
  }, [contacts, contactsLoading, selectedGroupId]);

  const selectedGroup: ChatGroupOption | null =
    contacts.groups.find((group) => group.id === selectedGroupId) ?? null;
  const selectedUserNames = selectedUserIds.map((id) => {
    const found = contacts.users.find((user) => user.id === id);
    return found ? displayName(found.nickname, found.username) : `Kullanıcı #${id}`;
  });
  const targetLabel =
    mode === "all"
      ? "Tüm kullanıcılara gönder"
      : mode === "direct"
        ? selectedUserIds.length
          ? `${selectedUserIds.length} kullanıcıya özel`
          : "Kullanıcı seç…"
        : selectedGroup
          ? `Grup: ${selectedGroup.name}`
          : "Grup seç…";

  const canSend =
    !sending &&
    !setupRequired &&
    draft.trim().length > 0 &&
    (mode !== "direct" || selectedUserIds.length > 0) &&
    (mode !== "group" || selectedGroupId !== null);

  function pickAll() {
    setMode("all");
    setError("");
    setDropdownOpen(false);
  }

  function pickUser(id: number) {
    const exists = selectedUserIds.includes(id);
    if (mode === "direct" && exists) {
      setSelectedUserIds(selectedUserIds.filter((value) => value !== id));
      setError("");
      return;
    }
    if (!exists) {
      if (selectedUserIds.length >= MAX_RECIPIENTS) {
        setError(`En fazla ${MAX_RECIPIENTS} alıcı seçilebilir.`);
        return;
      }
      setSelectedUserIds([...selectedUserIds, id]);
    }
    setMode("direct");
    setError("");
  }

  function removeSelectedUser(id: number) {
    setSelectedUserIds((previous) => previous.filter((value) => value !== id));
  }

  function pickGroup(id: number) {
    setSelectedGroupId(id);
    setMode("group");
    setError("");
    setDropdownOpen(false);
  }

  function toggleGroupMember(id: number) {
    if (groupMemberIds.includes(id)) {
      setGroupMemberIds(groupMemberIds.filter((value) => value !== id));
      return;
    }
    if (groupMemberIds.length >= MAX_GROUP_MEMBERS) {
      setError(`Gruba en fazla ${MAX_GROUP_MEMBERS} üye eklenebilir.`);
      return;
    }
    setGroupMemberIds([...groupMemberIds, id]);
    setError("");
  }

  async function toggleFavorite(user: ChatUserOption) {
    if (favoriteBusyId !== null) return;
    setFavoriteBusyId(user.id);
    try {
      await api("/api/chat/contacts", { action: "favorite", userId: user.id, favorite: !user.favorite });
      if (user.favorite && !user.active) {
        setSelectedUserIds((previous) => previous.filter((value) => value !== user.id));
        setGroupMemberIds((previous) => previous.filter((value) => value !== user.id));
      }
      await loadContacts();
      setError("");
    } catch (err) {
      setError((err as Error).message || "Favori güncellenemedi.");
    } finally {
      setFavoriteBusyId(null);
    }
  }

  async function createGroup() {
    const name = groupName.trim();
    if (name.length < 2 || name.length > 40) {
      setError("Grup adı 2-40 karakter olmalı.");
      return;
    }
    if (groupMemberIds.length === 0) {
      setError("Gruba en az bir üye ekleyin.");
      return;
    }
    if (groupSaving) return;
    setGroupSaving(true);
    try {
      const data = await api<{ group: { id: number; name: string; ownerId: number } }>("/api/chat/contacts", {
        action: "create_group",
        name,
        memberIds: groupMemberIds,
      });
      const created = data.group;
      setContacts((previous) => ({
        ...previous,
        groups: [
          {
            ...created,
            members: [
              { id: me.id, username: me.username, nickname: me.nickname, avatar: me.avatar },
              ...groupMemberIds.map((id) => {
                const found = previous.users.find((user) => user.id === id);
                return {
                  id,
                  username: found?.username ?? `Kullanıcı #${id}`,
                  nickname: found?.nickname ?? null,
                  avatar: found?.avatar ?? ("bay" as const),
                };
              }),
            ],
          },
          ...previous.groups.filter((group) => group.id !== created.id),
        ],
      }));
      setGroupFormOpen(false);
      setGroupName("");
      setGroupMemberIds([]);
      setSelectedGroupId(created.id);
      setMode("group");
      setDropdownOpen(false);
      setError("");
      void loadContacts();
    } catch (err) {
      setError((err as Error).message || "Grup oluşturulamadı.");
    } finally {
      setGroupSaving(false);
    }
  }

  async function send() {
    const body = draft.trim();
    if (!body || sending) return;
    if (setupRequired) {
      setError("Sohbet veritabanı kurulumu tamamlanmamış.");
      return;
    }
    if (mode === "direct" && selectedUserIds.length === 0) {
      setError("En az bir alıcı seçin.");
      return;
    }
    if (mode === "group" && selectedGroupId === null) {
      setError("Bir grup seçin.");
      return;
    }
    setSending(true);
    try {
      const payload: { body: string; audience: ChatAudience; recipientIds?: number[]; groupId?: number } = {
        body,
        audience: mode,
      };
      if (mode === "direct") payload.recipientIds = selectedUserIds;
      if (mode === "group" && selectedGroupId !== null) payload.groupId = selectedGroupId;
      const data = await api<{ message: ChatMessageRow }>("/api/chat", payload);
      append([data.message]);
      setDraft("");
      setError("");
      void load();
      void loadContacts();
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

      {setupRequired && (
        <div className="mt-2 rounded-md border border-[#ffb3ae]/40 bg-[#ffb3ae]/10 px-2.5 py-2 text-[11px] leading-snug text-[#ffb3ae]">
          Sohbet veritabanı kurulumu tamamlanmamış. Yönetici{" "}
          <span className="font-bold">20261224000012_chat_targeting.sql</span> migration&apos;ını çalıştırmalı.
        </div>
      )}

      <div ref={dropdownRef} className="relative mt-2">
        <button
          type="button"
          onClick={() => {
            if (setupRequired) return;
            setDropdownOpen((previous) => !previous);
            void loadContacts();
          }}
          disabled={setupRequired}
          aria-expanded={dropdownOpen}
          aria-haspopup="listbox"
          className="field flex h-9 w-full items-center justify-between gap-2 px-2.5 text-left text-xs font-bold disabled:cursor-not-allowed disabled:opacity-50"
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <Users size={13} className="shrink-0 text-gold" aria-hidden />
            <span className="truncate">{targetLabel}</span>
          </span>
          <ChevronDown
            size={14}
            className={`shrink-0 text-ink/50 transition-transform ${dropdownOpen ? "rotate-180" : ""}`}
            aria-hidden
          />
        </button>

        {dropdownOpen && !setupRequired && (
          <div className="absolute left-0 right-0 z-30 mt-1 max-h-80 overflow-y-auto rounded-md border border-line bg-[#0d1017] p-1.5 shadow-xl">
            <button
              type="button"
              onClick={pickAll}
              className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs font-bold ${
                mode === "all" ? "bg-gold/15 text-gold" : "text-ink/85 hover:bg-white/5"
              }`}
            >
              <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                mode === "all" ? "border-gold bg-gold text-black" : "border-line"
              }`}>
                {mode === "all" && <Check size={11} aria-hidden />}
              </span>
              Tüm kullanıcılara gönder
            </button>

            <div className="mt-1.5 border-t border-line/50 pt-1.5">
              <div className="flex items-center justify-between px-2 py-0.5">
                <span className="eyebrow !text-[9.5px]">Aktif / favori kullanıcılar</span>
                <span className="text-[9.5px] text-ink/40">{contacts.users.length}</span>
              </div>
              {contactsLoading ? (
                <p className="px-2 py-2 text-[11px] text-ink/45">Kullanıcılar yükleniyor…</p>
              ) : contacts.users.length === 0 ? (
                <p className="px-2 py-2 text-[11px] leading-snug text-ink/45">
                  Şu an aktif veya favori kullanıcı yok. Oyunda olan üyeler burada görünür.
                </p>
              ) : (
                <ul className="space-y-0.5">
                  {contacts.users.map((user) => {
                    const selected = selectedUserIds.includes(user.id) && mode === "direct";
                    return (
                      <li key={user.id} className="flex items-center gap-0.5 rounded hover:bg-white/5">
                        <button
                          type="button"
                          onClick={() => pickUser(user.id)}
                          className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1 text-left"
                        >
                          <span
                            className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                              selected ? "border-gold bg-gold text-black" : "border-line"
                            }`}
                          >
                            {selected && <Check size={11} aria-hidden />}
                          </span>
                          <UserAvatar avatar={user.avatar} size={18} />
                          <span className="truncate text-xs font-bold text-ink/90" title={`@${user.username}`}>
                            {displayName(user.nickname, user.username)}
                          </span>
                          {user.active && (
                            <span className="inline-flex shrink-0 items-center gap-1 text-[9.5px] font-bold text-emerald-400">
                              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden />
                              Aktif
                            </span>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => void toggleFavorite(user)}
                          disabled={favoriteBusyId === user.id}
                          aria-pressed={user.favorite}
                          aria-label={user.favorite ? `${user.username} favoriden çıkar` : `${user.username} favorilere ekle`}
                          title={user.favorite ? "Favoriden çıkar" : "Favorilere ekle"}
                          className={`shrink-0 rounded p-1.5 disabled:opacity-40 ${
                            user.favorite ? "text-gold" : "text-ink/35 hover:text-gold"
                          }`}
                        >
                          <Star size={13} fill={user.favorite ? "currentColor" : "none"} aria-hidden />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="mt-1.5 border-t border-line/50 pt-1.5">
              <div className="flex items-center justify-between px-2 py-0.5">
                <span className="eyebrow !text-[9.5px]">Gruplar</span>
                <button
                  type="button"
                  onClick={() => {
                    setGroupFormOpen((previous) => !previous);
                    setError("");
                  }}
                  className="inline-flex items-center gap-0.5 text-[10px] font-bold text-gold hover:underline"
                >
                  <Plus size={11} aria-hidden /> Yeni grup
                </button>
              </div>
              {contacts.groups.length === 0 ? (
                <p className="px-2 py-1.5 text-[11px] text-ink/45">Henüz grubunuz yok.</p>
              ) : (
                <ul className="space-y-0.5">
                  {contacts.groups.map((group) => {
                    const selected = mode === "group" && selectedGroupId === group.id;
                    return (
                      <li key={group.id}>
                        <button
                          type="button"
                          onClick={() => pickGroup(group.id)}
                          className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-xs ${
                            selected ? "bg-gold/15 text-gold" : "text-ink/85 hover:bg-white/5"
                          }`}
                        >
                          <span className="truncate font-bold">{group.name}</span>
                          <span className="shrink-0 text-[9.5px] text-ink/45">{group.members.length} üye</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}

              {groupFormOpen && (
                <div className="mt-1.5 rounded-md border border-line/60 bg-black/40 p-2">
                  <div className="flex items-center justify-between">
                    <span className="eyebrow !text-[9.5px]">Yeni grup oluştur</span>
                    <button
                      type="button"
                      onClick={() => setGroupFormOpen(false)}
                      aria-label="Grup formunu kapat"
                      className="rounded p-0.5 text-ink/45 hover:text-ink"
                    >
                      <X size={12} aria-hidden />
                    </button>
                  </div>
                  <input
                    value={groupName}
                    onChange={(event) => setGroupName(event.target.value)}
                    maxLength={40}
                    placeholder="Grup adı (2-40 karakter)"
                    aria-label="Grup adı"
                    className="field mt-1.5 h-8 text-xs"
                  />
                  <p className="mt-1.5 text-[9.5px] font-bold uppercase tracking-wide text-ink/40">
                    Üyeler ({groupMemberIds.length}/{MAX_GROUP_MEMBERS})
                  </p>
                  <div className="mt-1 max-h-24 space-y-0.5 overflow-y-auto">
                    {contacts.users.length === 0 ? (
                      <p className="py-1 text-[11px] text-ink/45">Eklenebilecek kullanıcı yok.</p>
                    ) : (
                      contacts.users.map((user) => {
                        const chosen = groupMemberIds.includes(user.id);
                        return (
                          <button
                            type="button"
                            key={user.id}
                            onClick={() => toggleGroupMember(user.id)}
                            className="flex w-full items-center gap-2 rounded px-1 py-0.5 text-left text-[11px] hover:bg-white/5"
                          >
                            <span
                              className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border ${
                                chosen ? "border-gold bg-gold text-black" : "border-line"
                              }`}
                            >
                              {chosen && <Check size={9} aria-hidden />}
                            </span>
                            <UserAvatar avatar={user.avatar} size={14} />
                            <span className="truncate text-ink/85" title={`@${user.username}`}>
                              {displayName(user.nickname, user.username)}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void createGroup()}
                    disabled={groupSaving || groupName.trim().length < 2 || groupMemberIds.length === 0}
                    className="btn btn-gold btn-sm mt-2 w-full disabled:opacity-50"
                  >
                    {groupSaving ? <Spinner size={12} /> : "Grubu Oluştur"}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {mode === "direct" && selectedUserIds.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {selectedUserIds.map((id, index) => (
            <span
              key={id}
              className="inline-flex items-center gap-1 rounded-full border border-gold/40 bg-gold/10 px-2 py-0.5 text-[10px] font-bold text-gold"
            >
              {selectedUserNames[index]}
              <button
                type="button"
                onClick={() => removeSelectedUser(id)}
                aria-label={`${selectedUserNames[index]} alıcı listesinden kaldır`}
                className="rounded-full text-gold/70 hover:text-gold"
              >
                <X size={10} aria-hidden />
              </button>
            </span>
          ))}
        </div>
      )}
      {mode === "group" && selectedGroup && (
        <div className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-gold/40 bg-gold/10 px-2 py-0.5 text-[10px] font-bold text-gold">
          <Users size={10} aria-hidden /> {selectedGroup.name} · {selectedGroup.members.length} üye
        </div>
      )}

      <div
        ref={listRef}
        className="mt-2 h-56 space-y-1.5 overflow-y-auto rounded-md border border-line/60 bg-black/60 p-2"
        aria-live="polite"
      >
        {setupRequired ? (
          <p className="pt-16 text-center text-xs text-ink/50">Sohbet kurulumu bekleniyor.</p>
        ) : loading ? (
          <p className="pt-16 text-center text-xs text-ink/50">Sohbet yükleniyor…</p>
        ) : messages.length === 0 ? (
          <p className="pt-16 text-center text-xs text-ink/50">Henüz mesaj yok. İlk mesajı siz yazın.</p>
        ) : (
          <ul className="space-y-1.5">
            {messages.map((message) => {
              const mine = message.userId === me.id;
              const senderName = displayName(message.nickname, message.username);
              return (
                <li key={message.id} className={`flex items-start gap-1.5 ${mine ? "flex-row-reverse" : ""}`}>
                  <UserAvatar avatar={message.avatar} size={22} className="mt-0.5" />
                  <div
                    className={`max-w-[82%] rounded-lg border px-2.5 py-1.5 text-[12.5px] leading-snug ${
                      mine ? "border-gold/50 bg-gold/15 text-ink" : "border-line/70 bg-panel text-ink/90"
                    }`}
                  >
                    <div className="mb-0.5 flex items-center justify-between gap-2 text-[10px]">
                      <span className="truncate font-extrabold text-gold" title={`@${message.username}`}>
                        {mine ? `${senderName} (Siz)` : senderName}
                      </span>
                      <span className="shrink-0 tabular-nums text-ink/45">{clockLabel(message.createdAt)}</span>
                    </div>
                    {message.audience !== "all" && (
                      <div className="mb-0.5 truncate text-[9.5px] font-bold uppercase tracking-wide text-ink/45">
                        {audienceLabel(message)}
                      </div>
                    )}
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
          disabled={setupRequired}
          placeholder={
            mode === "all"
              ? "Tüm kullanıcılara mesaj yaz…"
              : mode === "direct"
                ? "Seçili kullanıcılara mesaj yaz…"
                : "Gruba mesaj yaz…"
          }
          aria-label="Sohbet mesajı"
          className="field h-auto min-h-[42px] flex-1 resize-none py-2 text-[13px] disabled:cursor-not-allowed disabled:opacity-50"
        />
        <button
          type="submit"
          className="btn btn-gold btn-sm !h-[42px] !w-[42px] shrink-0 !px-0"
          disabled={!canSend}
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
