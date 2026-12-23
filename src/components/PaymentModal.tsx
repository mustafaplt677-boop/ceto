"use client";

import { Check, Copy, Wallet } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useToast } from "@/components/providers";
import { Badge, ErrorNote, Loading, Modal, Spinner } from "@/components/ui";
import { api } from "@/lib/client";
import { PAYMENT_STATUS_LABELS } from "@/lib/constants";
import { formatDateTime, formatNumber } from "@/lib/format";
import type { MemberPaymentMethod, MemberPaymentRow } from "@/lib/types";

function statusTone(status: MemberPaymentRow["status"]) {
  if (status === "approved") return "gold" as const;
  if (status === "rejected") return "alert" as const;
  return "muted" as const;
}

/** Member-facing credit top-up flow: shows active payment methods and files a payment request. */
export function PaymentModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const [methods, setMethods] = useState<MemberPaymentMethod[]>([]);
  const [paymentNote, setPaymentNote] = useState("");
  const [rows, setRows] = useState<MemberPaymentRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [form, setForm] = useState({ methodId: "", amount: "", reference: "", note: "" });
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [methodData, paymentData] = await Promise.all([
        api<{ methods: MemberPaymentMethod[]; paymentNote: string }>("/api/payment-methods"),
        api<{ rows: MemberPaymentRow[] }>("/api/payments"),
      ]);
      setMethods(methodData.methods);
      setPaymentNote(methodData.paymentNote);
      setRows(paymentData.rows);
      setForm((current) => ({
        ...current,
        methodId:
          current.methodId && methodData.methods.some((m) => String(m.id) === current.methodId)
            ? current.methodId
            : methodData.methods[0]
              ? String(methodData.methods[0].id)
              : "",
      }));
    } catch (error) {
      setLoadError((error as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    void load();
    const timer = window.setInterval(() => {
      api<{ rows: MemberPaymentRow[] }>("/api/payments")
        .then((data) => setRows(data.rows))
        .catch(() => undefined);
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [open, load]);

  async function copyAddress(method: MemberPaymentMethod) {
    if (!method.address) return;
    try {
      await navigator.clipboard.writeText(method.address);
      setCopied(method.id);
      window.setTimeout(() => setCopied((current) => (current === method.id ? null : current)), 1500);
      toast.success("Adres kopyalandı.");
    } catch {
      toast.error("Adres kopyalanamadı; elle seçip kopyalayın.");
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    const methodId = Number(form.methodId);
    const amount = Number(form.amount);
    if (!methodId) {
      setFormError("Ödeme yöntemi seçin.");
      return;
    }
    if (!Number.isInteger(amount) || amount <= 0) {
      setFormError("Geçerli bir kredi miktarı girin.");
      return;
    }
    if (form.reference.trim().length < 3) {
      setFormError("İşlem referansı en az 3 karakter olmalı.");
      return;
    }
    setBusy(true);
    try {
      const { request } = await api<{ request: MemberPaymentRow }>("/api/payments", {
        methodId,
        amount,
        reference: form.reference.trim(),
        note: form.note.trim() || undefined,
      });
      setRows((list) => [request, ...list]);
      setForm((current) => ({ ...current, amount: "", reference: "", note: "" }));
      toast.success(`Ödeme bildirimi #${request.id} alındı. Yönetici onayından sonra krediniz yüklenecek.`);
    } catch (error) {
      setFormError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const selectedMethod = methods.find((m) => String(m.id) === form.methodId) ?? methods[0] ?? null;

  return (
    <Modal open={open} onClose={onClose} title="Kredi Yükle / Ödeme Bildir" wide>
      {loadError && <ErrorNote message={loadError} onRetry={load} />}
      {loading && !methods.length && !rows.length ? (
        <Loading label="Ödeme bilgileri yükleniyor…" />
      ) : (
        <div className="space-y-5">
          {paymentNote && (
            <p className="rounded-md border border-gold/50 bg-gold/10 px-3 py-2 text-sm font-semibold text-gold">{paymentNote}</p>
          )}

          <section>
            <h3 className="eyebrow mb-2">Ödeme Yöntemleri</h3>
            {methods.length === 0 ? (
              <p className="rounded-md border border-line bg-black px-3 py-3 text-sm text-ink/65">
                Şu anda aktif ödeme yöntemi bulunmuyor. Lütfen daha sonra tekrar deneyin.
              </p>
            ) : (
              <ul className="space-y-2">
                {methods.map((method) => (
                  <li key={method.id} className="rounded-md border border-line bg-black px-3 py-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-extrabold text-gold">{method.name}</span>
                      {method.network && <Badge tone="gold">{method.network}</Badge>}
                    </div>
                    {method.description && <p className="mt-1 text-xs text-ink/65">{method.description}</p>}
                    {method.address ? (
                      <div className="mt-2 flex items-start gap-2">
                        <code className="min-w-0 flex-1 rounded border border-line bg-panel px-2 py-1.5 font-mono text-xs break-all text-ink select-all">
                          {method.address}
                        </code>
                        <button type="button" className="btn btn-outline btn-sm shrink-0" onClick={() => copyAddress(method)}>
                          {copied === method.id ? <Check size={13} /> : <Copy size={13} />}
                          {copied === method.id ? "Kopyalandı" : "Kopyala"}
                        </button>
                      </div>
                    ) : (
                      <p className="mt-2 text-xs text-ink/55">Adres henüz eklenmedi.</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {methods.length > 0 && (
            <form onSubmit={submit} className="rounded-md border border-line p-3">
              <h3 className="eyebrow mb-2">Ödeme Bildirimi Gönder</h3>
              <p className="mb-3 text-xs text-ink/60">
                Ödemeyi yaptıktan sonra aşağıdaki formu doldurun. Yönetici kontrol ettikten sonra krediniz bakiyenize eklenir.
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="field-label">Ödeme yöntemi</span>
                  <select
                    className="field"
                    value={form.methodId}
                    onChange={(e) => setForm((f) => ({ ...f, methodId: e.target.value }))}
                  >
                    {methods.map((method) => (
                      <option key={method.id} value={method.id}>
                        {method.name}
                        {method.network ? ` (${method.network})` : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="field-label">Kredi miktarı</span>
                  <input
                    className="field"
                    type="number"
                    min={1}
                    step={1}
                    inputMode="numeric"
                    placeholder="Örn. 100"
                    value={form.amount}
                    onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
                  />
                </label>
                <label className="block sm:col-span-2">
                  <span className="field-label">İşlem referansı / TX numarası</span>
                  <input
                    className="field"
                    maxLength={200}
                    placeholder="Gönderdiğiniz işlemin referans numarası"
                    value={form.reference}
                    onChange={(e) => setForm((f) => ({ ...f, reference: e.target.value }))}
                  />
                </label>
                <label className="block sm:col-span-2">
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
              {selectedMethod && (
                <p className="mt-2 text-xs text-ink/55">
                  Seçili yöntem: <span className="font-bold text-gold">{selectedMethod.name}</span>
                  {selectedMethod.network ? ` (${selectedMethod.network})` : ""}
                </p>
              )}
              {formError && (
                <p role="alert" className="mt-2 text-sm font-semibold text-[#ff928b]">
                  {formError}
                </p>
              )}
              <button type="submit" className="btn btn-gold mt-3 w-full" disabled={busy}>
                {busy ? <Spinner size={14} /> : <Wallet size={15} />}
                Ödeme Bildirimini Gönder
              </button>
            </form>
          )}

          <section>
            <h3 className="eyebrow mb-2">Taleplerim ({rows.length})</h3>
            {rows.length === 0 ? (
              <p className="text-sm text-ink/55">Henüz ödeme bildiriminiz yok.</p>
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
                      {row.methodName} · Referans: <span className="font-semibold text-ink/80">{row.reference}</span> ·{" "}
                      {formatDateTime(row.createdAt, true)}
                    </div>
                    {row.note && <div className="mt-1 text-xs text-ink/55">Notunuz: {row.note}</div>}
                    {row.adminNote && (
                      <div className="mt-1 text-xs text-gold">Yönetici notu: {row.adminNote}</div>
                    )}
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
