"use client";

import { ArrowDown, ArrowUp, Check, Copy, CreditCard, Pencil, Plus, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { PageHeader, useApi } from "@/components/admin/common";
import { useToast } from "@/components/providers";
import { Badge, ConfirmDialog, EmptyState, ErrorNote, Loading, Modal, Spinner } from "@/components/ui";
import { useRealtime } from "@/components/useRealtime";
import { api } from "@/lib/client";
import type { PaymentMethodRow } from "@/lib/types";

type MethodDraft = {
  id: number | null;
  name: string;
  network: string;
  address: string;
  description: string;
  isActive: boolean;
};

const EMPTY_DRAFT: MethodDraft = { id: null, name: "", network: "", address: "", description: "", isActive: false };

export default function PaymentMethodsPage() {
  const toast = useToast();
  const { data, error, reload } = useApi<{ methods: PaymentMethodRow[] }>("/api/admin/payment-methods", 0);
  useRealtime("admin", "refresh", reload);
  const [draft, setDraft] = useState<MethodDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionBusy, setActionBusy] = useState<number | null>(null);
  const [deleting, setDeleting] = useState<PaymentMethodRow | null>(null);
  const [copied, setCopied] = useState<number | null>(null);
  const methods = data?.methods ?? [];

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft) return;
    if (draft.name.trim().length < 2) {
      toast.error("Yöntem adı en az 2 karakter olmalı.");
      return;
    }
    setBusy(true);
    try {
      const body =
        draft.id === null
          ? {
              action: "create",
              name: draft.name,
              network: draft.network,
              address: draft.address,
              description: draft.description,
              isActive: draft.isActive,
            }
          : {
              action: "update",
              id: draft.id,
              name: draft.name,
              network: draft.network,
              address: draft.address,
              description: draft.description,
            };
      await api("/api/admin/payment-methods", body);
      toast.success(draft.id === null ? "Ödeme yöntemi eklendi." : "Ödeme yöntemi güncellendi.");
      setDraft(null);
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function runAction(id: number, body: Record<string, unknown>, success: string) {
    setActionBusy(id);
    try {
      await api("/api/admin/payment-methods", body);
      toast.success(success);
      reload();
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    } finally {
      setActionBusy(null);
    }
  }

  async function copyAddress(method: PaymentMethodRow) {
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

  return (
    <>
      <PageHeader
        title="Ödeme Yöntemleri"
        description="BTC, USDT TRC20 ve diğer ödeme yöntemlerini yönetin. Aktif yöntemler üyelerin ödeme ekranında görünür."
        actions={
          <button type="button" className="btn btn-gold" onClick={() => setDraft({ ...EMPTY_DRAFT })}>
            <Plus size={15} /> Yeni Yöntem Ekle
          </button>
        }
      />

      {error && (
        <div className="mb-3 overflow-hidden rounded-lg">
          <ErrorNote message={error} onRetry={reload} />
        </div>
      )}
      {!data ? (
        !error && <Loading />
      ) : methods.length === 0 ? (
        <div className="panel">
          <EmptyState
            icon={<CreditCard size={22} />}
            title="Henüz ödeme yöntemi yok"
            text="Yeni Yöntem Ekle ile BTC veya USDT TRC20 adresi ekleyebilirsiniz."
            action={
              <button type="button" className="btn btn-gold btn-sm" onClick={() => setDraft({ ...EMPTY_DRAFT })}>
                <Plus size={14} /> Yeni Yöntem Ekle
              </button>
            }
          />
        </div>
      ) : (
        <ul className="space-y-3">
          {methods.map((method, index) => (
            <li key={method.id} className="panel p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-black text-ink/40 tabular-nums">{index + 1}.</span>
                    <span className="text-base font-extrabold text-gold">{method.name}</span>
                    {method.network && <Badge tone="gold">{method.network}</Badge>}
                    <Badge tone={method.isActive ? "gold" : "muted"}>{method.isActive ? "Aktif" : "Pasif"}</Badge>
                  </div>
                  {method.description && <p className="mt-1 text-sm text-ink/70">{method.description}</p>}
                  {method.address ? (
                    <div className="mt-2 flex items-start gap-2">
                      <code className="min-w-0 flex-1 rounded border border-line bg-black px-2 py-1.5 font-mono text-xs break-all text-ink select-all">
                        {method.address}
                      </code>
                      <button type="button" className="btn btn-outline btn-sm shrink-0" onClick={() => void copyAddress(method)}>
                        {copied === method.id ? <Check size={13} /> : <Copy size={13} />}
                        {copied === method.id ? "Kopyalandı" : "Kopyala"}
                      </button>
                    </div>
                  ) : (
                    <p className="mt-2 text-xs font-semibold text-[#ff928b]">Adres henüz girilmedi. Üyeler bu yöntemle ödeme yapamaz.</p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    className={`btn btn-sm ${method.isActive ? "btn-outline" : "btn-gold"}`}
                    disabled={actionBusy === method.id}
                    onClick={() =>
                      void runAction(
                        method.id,
                        { action: "toggle", id: method.id, isActive: !method.isActive },
                        method.isActive ? "Yöntem pasif yapıldı." : "Yöntem aktif yapıldı.",
                      )
                    }
                  >
                    {method.isActive ? "Pasif Yap" : "Aktif Yap"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() =>
                      setDraft({
                        id: method.id,
                        name: method.name,
                        network: method.network,
                        address: method.address,
                        description: method.description,
                        isActive: method.isActive,
                      })
                    }
                  >
                    <Pencil size={13} /> Düzenle
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm !px-2"
                    title="Yukarı taşı"
                    aria-label="Yukarı taşı"
                    disabled={index === 0 || actionBusy === method.id}
                    onClick={() => void runAction(method.id, { action: "move", id: method.id, direction: "up" }, "Sıralama güncellendi.")}
                  >
                    <ArrowUp size={13} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm !px-2"
                    title="Aşağı taşı"
                    aria-label="Aşağı taşı"
                    disabled={index === methods.length - 1 || actionBusy === method.id}
                    onClick={() => void runAction(method.id, { action: "move", id: method.id, direction: "down" }, "Sıralama güncellendi.")}
                  >
                    <ArrowDown size={13} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm !px-2 !text-[#ff928b]"
                    title="Sil"
                    aria-label="Sil"
                    disabled={actionBusy === method.id}
                    onClick={() => setDeleting(method)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      <Modal
        open={draft !== null}
        onClose={() => {
          if (!busy) setDraft(null);
        }}
        title={draft?.id === null ? "Yeni Ödeme Yöntemi" : "Ödeme Yöntemini Düzenle"}
      >
        {draft && (
          <form onSubmit={save} className="space-y-3">
            <label className="block">
              <span className="field-label">Yöntem adı</span>
              <input
                className="field"
                maxLength={60}
                placeholder="Örn. Bitcoin"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                data-autofocus
              />
            </label>
            <label className="block">
              <span className="field-label">Ağ / kısaltma</span>
              <input
                className="field"
                maxLength={60}
                placeholder="Örn. BTC veya USDT TRC20"
                value={draft.network}
                onChange={(e) => setDraft({ ...draft, network: e.target.value })}
              />
            </label>
            <label className="block">
              <span className="field-label">Cüzdan adresi</span>
              <textarea
                className="field min-h-16 resize-y font-mono text-xs"
                maxLength={200}
                placeholder="Gönderim yapılacak adres"
                value={draft.address}
                onChange={(e) => setDraft({ ...draft, address: e.target.value })}
              />
            </label>
            <label className="block">
              <span className="field-label">Açıklama</span>
              <input
                className="field"
                maxLength={500}
                placeholder="Üyeye gösterilecek kısa açıklama"
                value={draft.description}
                onChange={(e) => setDraft({ ...draft, description: e.target.value })}
              />
            </label>
            {draft.id === null && (
              <label className="flex items-center gap-2 text-sm font-semibold">
                <input
                  type="checkbox"
                  checked={draft.isActive}
                  onChange={(e) => setDraft({ ...draft, isActive: e.target.checked })}
                />
                Oluştururken aktif olsun (adres girildiyse işaretleyin)
              </label>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn btn-outline" onClick={() => setDraft(null)} disabled={busy}>
                Vazgeç
              </button>
              <button type="submit" className="btn btn-gold" disabled={busy}>
                {busy && <Spinner size={14} />}
                Kaydet
              </button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={deleting !== null}
        title="Ödeme Yöntemi Silinsin mi?"
        confirmLabel="Sil"
        danger
        busy={actionBusy !== null}
        onCancel={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          const ok = await runAction(deleting.id, { action: "delete", id: deleting.id }, "Ödeme yöntemi silindi.");
          if (ok) setDeleting(null);
        }}
      >
        {deleting && (
          <p>
            <strong className="text-gold">{deleting.name}</strong> kalıcı olarak silinecek. Bekleyen ödeme talebi olan yöntemler silinemez; bu durumda yöntemi pasif yapın.
          </p>
        )}
      </ConfirmDialog>
    </>
  );
}
