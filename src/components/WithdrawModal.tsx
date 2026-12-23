"use client";

import { Banknote, Landmark } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useSession, useToast } from "@/components/providers";
import { Badge, ErrorNote, Loading, Modal, Spinner } from "@/components/ui";
import { api } from "@/lib/client";
import { PAYMENT_STATUS_LABELS, WITHDRAW_MODE_DESCRIPTIONS, WITHDRAW_MODES } from "@/lib/constants";
import { formatDateTime, formatNumber } from "@/lib/format";
import type { MemberWithdrawalRow, MemberWithdrawalsResponse, WithdrawSummary } from "@/lib/types";

function statusTone(status: MemberWithdrawalRow["status"]) {
  if (status === "approved") return "gold" as const;
  if (status === "rejected") return "alert" as const;
  return "muted" as const;
}

function maskIban(value: string) {
  return value.length > 8 ? `${value.slice(0, 4)} •••• ${value.slice(-4)}` : value;
}

const IBAN_RE = /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/;

/** Member-facing withdrawal flow: shows the withdrawable limit for the admin-selected mode and files a request. */
export function WithdrawModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const { me } = useSession();
  const [rows, setRows] = useState<MemberWithdrawalRow[]>([]);
  const [summary, setSummary] = useState<WithdrawSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [form, setForm] = useState({ amount: "", accountHolder: "", iban: "", bankName: "", note: "" });
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await api<MemberWithdrawalsResponse>("/api/withdrawals");
      setRows(data.rows);
      setSummary(data.summary);
    } catch (error) {
      setLoadError((error as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    setForm((current) => ({ ...current, accountHolder: current.accountHolder || (me?.fullName ?? "") }));
    void load();
    const timer = window.setInterval(() => {
      api<MemberWithdrawalsResponse>("/api/withdrawals")
        .then((data) => {
          setRows(data.rows);
          setSummary(data.summary);
        })
        .catch(() => undefined);
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [open, load, me?.fullName]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    const amount = Number(form.amount);
    const accountHolder = form.accountHolder.trim();
    const iban = form.iban.replace(/\s+/g, "").toUpperCase();
    if (!Number.isInteger(amount) || amount <= 0) {
      setFormError("Geçerli bir kredi tutarı girin.");
      return;
    }
    if (summary && amount > summary.maxWithdrawable) {
      setFormError(`Çekilebilir tutar en fazla ${formatNumber(summary.maxWithdrawable)} kredi.`);
      return;
    }
    if (accountHolder.length < 3) {
      setFormError("Hesap sahibi ad soyad en az 3 karakter olmalı.");
      return;
    }
    if (!IBAN_RE.test(iban)) {
      setFormError("Geçerli bir IBAN girin (ör. TR00 0000 0000 0000 0000 0000 00).");
      return;
    }
    setBusy(true);
    try {
      const result = await api<{ request: MemberWithdrawalRow; summary: WithdrawSummary }>("/api/withdrawals", {
        amount,
        accountHolder,
        iban,
        bankName: form.bankName.trim() || undefined,
        note: form.note.trim() || undefined,
      });
      setRows((list) => [result.request, ...list]);
      setSummary(result.summary);
      setForm((current) => ({ ...current, amount: "", note: "" }));
      toast.success(
        `Çekim talebi #${result.request.id} alındı (${formatNumber(result.request.amount)} kredi). Yönetici onayından sonra tutar bakiyenizden düşülür.`,
      );
    } catch (error) {
      setFormError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const max = summary?.maxWithdrawable ?? 0;
  const canRequest = !!summary && max > 0;

  return (
    <Modal open={open} onClose={onClose} title="Para Çekme Talebi (Banka Hesabına)" wide>
      {loadError && <ErrorNote message={loadError} onRetry={load} />}
      {loading && !summary && !rows.length ? (
        <Loading label="Çekim bilgileri yükleniyor…" />
      ) : (
        <div className="space-y-5">
          {summary && (
            <section className="rounded-lg border border-gold/50 bg-gold/10 px-4 py-3">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <div className="eyebrow">Çekilebilir Tutar</div>
                  <div className="flex items-center gap-1.5 text-2xl font-black text-gold tabular-nums">
                    <Landmark size={20} aria-hidden /> {formatNumber(summary.maxWithdrawable)}
                    <span className="text-sm font-semibold text-ink/60">kredi</span>
                  </div>
                </div>
                <div className="text-right text-xs text-ink/70 tabular-nums">
                  <div>
                    Kredi bakiyeniz: <strong className="text-ink">{formatNumber(summary.balance)}</strong>
                  </div>
                  {summary.pendingAmount > 0 && (
                    <div>
                      Onay bekleyen talepler: <strong className="text-gold">{formatNumber(summary.pendingAmount)}</strong>
                    </div>
                  )}
                  <div>
                    Çekim kapsamı: <strong className="text-gold">{WITHDRAW_MODES[summary.mode]}</strong>
                  </div>
                </div>
              </div>
              <p className="mt-2 text-xs text-ink/65">{WITHDRAW_MODE_DESCRIPTIONS[summary.mode]}</p>
              <div className="mt-2 grid grid-cols-3 gap-2 text-[11px] text-ink/60 tabular-nums">
                <div>
                  Toplam yatırım: <strong className="text-ink/85">{formatNumber(summary.totalLoaded)}</strong>
                </div>
                <div>
                  Toplam kazanç: <strong className="text-ink/85">{formatNumber(summary.totalWon)}</strong>
                </div>
                <div>
                  Çekilen: <strong className="text-ink/85">{formatNumber(summary.totalWithdrawn)}</strong>
                </div>
              </div>
            </section>
          )}

          <form onSubmit={submit} className="rounded-md border border-line p-3">
            <h3 className="eyebrow mb-2">Yeni Çekim Talebi</h3>
            <p className="mb-3 text-xs text-ink/60">
              Çekim talebiniz yönetici onayına düşer. Onaylandığında yazdığınız tutar kredi bakiyenizden düşülür ve banka
              hesabınıza transfer yönetici tarafından yapılır. Reddedilen taleplerde bakiyeniz değişmez.
            </p>
            {!canRequest && summary && (
              <p className="mb-3 rounded-md border border-line bg-black px-3 py-2 text-xs text-ink/65">
                Şu anda çekilebilir bakiyeniz yok. Geçerli kapsam: <strong className="text-gold">{WITHDRAW_MODES[summary.mode]}</strong>.
                {summary.pendingAmount > 0 ? " Bekleyen talepleriniz sonuçlandığında limit yeniden hesaplanır." : ""}
              </p>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="field-label">Çekim tutarı (kredi)</span>
                <div className="flex gap-2">
                  <input
                    className="field min-w-0 flex-1"
                    type="number"
                    min={1}
                    max={max > 0 ? max : undefined}
                    step={1}
                    inputMode="numeric"
                    placeholder="Örn. 500"
                    value={form.amount}
                    onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
                  />
                  <button
                    type="button"
                    className="btn btn-outline btn-sm shrink-0"
                    disabled={!canRequest}
                    onClick={() => setForm((f) => ({ ...f, amount: String(max) }))}
                  >
                    Tümünü Çek
                  </button>
                </div>
              </label>
              <label className="block">
                <span className="field-label">Hesap sahibi (ad soyad)</span>
                <input
                  className="field"
                  maxLength={120}
                  placeholder="Örn. Ayşe Yılmaz"
                  value={form.accountHolder}
                  onChange={(e) => setForm((f) => ({ ...f, accountHolder: e.target.value }))}
                />
              </label>
              <label className="block sm:col-span-2">
                <span className="field-label">IBAN</span>
                <input
                  className="field font-mono"
                  maxLength={40}
                  autoCapitalize="characters"
                  spellCheck={false}
                  placeholder="TR00 0000 0000 0000 0000 0000 00"
                  value={form.iban}
                  onChange={(e) => setForm((f) => ({ ...f, iban: e.target.value }))}
                />
              </label>
              <label className="block">
                <span className="field-label">Banka (isteğe bağlı)</span>
                <input
                  className="field"
                  maxLength={80}
                  placeholder="Örn. Ziraat Bankası"
                  value={form.bankName}
                  onChange={(e) => setForm((f) => ({ ...f, bankName: e.target.value }))}
                />
              </label>
              <label className="block">
                <span className="field-label">Not (isteğe bağlı)</span>
                <input
                  className="field"
                  maxLength={300}
                  placeholder="Eklemek istediğiniz bilgi"
                  value={form.note}
                  onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
                />
              </label>
            </div>
            {formError && (
              <p role="alert" className="mt-2 text-sm font-semibold text-[#ff928b]">
                {formError}
              </p>
            )}
            <button type="submit" className="btn btn-gold mt-3 w-full" disabled={busy || !canRequest}>
              {busy ? <Spinner size={14} /> : <Banknote size={15} />}
              Çekim Talebini Gönder
            </button>
          </form>

          <section>
            <h3 className="eyebrow mb-2">Çekim Taleplerim ({rows.length})</h3>
            {rows.length === 0 ? (
              <p className="text-sm text-ink/55">Henüz çekim talebiniz yok.</p>
            ) : (
              <ul className="space-y-2">
                {rows.map((row) => (
                  <li key={row.id} className="rounded-md border border-line bg-black px-3 py-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-extrabold text-gold">
                        #{row.id} · {formatNumber(row.amount)} kredi
                      </span>
                      <Badge tone={statusTone(row.status)}>{PAYMENT_STATUS_LABELS[row.status]}</Badge>
                    </div>
                    <div className="mt-1 text-xs text-ink/60">
                      IBAN: <span className="font-mono text-ink/80">{maskIban(row.iban)}</span> · Hesap sahibi:{" "}
                      <span className="font-semibold text-ink/80">{row.accountHolder}</span>
                      {row.bankName ? ` · ${row.bankName}` : ""} · {formatDateTime(row.createdAt, true)}
                    </div>
                    {row.note && <div className="mt-1 text-xs text-ink/55">Notunuz: {row.note}</div>}
                    {row.adminNote && <div className="mt-1 text-xs text-gold">Yönetici notu: {row.adminNote}</div>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </Modal>
  );
}
