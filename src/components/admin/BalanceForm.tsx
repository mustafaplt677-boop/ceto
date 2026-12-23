"use client";

import { Minus, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useToast } from "@/components/providers";
import { ConfirmDialog } from "@/components/ui";
import { api } from "@/lib/client";
import { MAX_ADJUSTMENT } from "@/lib/constants";
import { formatNumber } from "@/lib/format";

const QUICK = [100, 250, 500, 1000];

/** Load entertainment credits onto a member (or correct a mistake), with confirmation. */
export function BalanceForm({
  member,
  onDone,
}: {
  member: { id: number; username: string; balance: number };
  onDone: (balance: number) => void;
}) {
  const toast = useToast();
  const [direction, setDirection] = useState<"load" | "deduct">("load");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const value = Number(amount);
  const next = direction === "load" ? member.balance + value : member.balance - value;
  const action = direction === "load" ? "yüklenecek" : "düşülecek";

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!Number.isInteger(value) || value <= 0 || value > MAX_ADJUSTMENT) {
      return toast.error("1 ile 1.000.000 arasında tam sayı bir tutar girin.");
    }
    if (next < 0) return toast.error("Düşülecek tutar bakiyeden büyük olamaz.");
    setConfirming(true);
  }

  async function apply() {
    setBusy(true);
    try {
      const result = await api<{ balance: number }>(`/api/admin/members/${member.id}`, {
        action: "balance",
        direction,
        amount: value,
        note,
      });
      toast.success(`${member.username}: yeni bakiye ${formatNumber(result.balance)} kredi.`);
      setAmount("");
      setNote("");
      setConfirming(false);
      onDone(result.balance);
    } catch (error) {
      toast.error((error as Error).message);
      setConfirming(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3" noValidate>
      <div className="grid grid-cols-2 overflow-hidden rounded-md border border-line" role="group" aria-label="İşlem yönü">
        {(
          [
            ["load", "Yükle", Plus],
            ["deduct", "Düş (düzeltme)", Minus],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            aria-pressed={direction === key}
            onClick={() => setDirection(key)}
            className={`flex h-9 items-center justify-center gap-1.5 text-sm font-extrabold ${
              direction === key ? "bg-gold text-black" : "text-ink hover:bg-gold/10"
            }`}
          >
            <Icon size={14} aria-hidden />
            {label}
          </button>
        ))}
      </div>
      <label className="block">
        <span className="field-label">Tutar (kredi)</span>
        <input
          className="field tabular-nums"
          inputMode="numeric"
          placeholder="Örn. 500"
          value={amount}
          onChange={(e) => setAmount(e.target.value.replace(/\D/g, "").slice(0, 7))}
        />
      </label>
      <div className="flex flex-wrap gap-1.5">
        {QUICK.map((q) => (
          <button key={q} type="button" className="btn btn-outline btn-sm" onClick={() => setAmount(String(q))}>
            {formatNumber(q)}
          </button>
        ))}
      </div>
      <label className="block">
        <span className="field-label">Not (isteğe bağlı)</span>
        <input className="field" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <button type="submit" className="btn btn-gold w-full" disabled={!amount}>
        {direction === "load" ? "Bakiye Yükle" : "Bakiyeden Düş"}
      </button>

      <ConfirmDialog
        open={confirming}
        title="İşlemi Onayla"
        confirmLabel={direction === "load" ? "Yükle" : "Düş"}
        danger={direction === "deduct"}
        busy={busy}
        onConfirm={apply}
        onCancel={() => setConfirming(false)}
      >
        <p>
          <strong className="text-gold">{member.username}</strong> üyesine <strong className="text-gold">{formatNumber(value)} kredi</strong> {action}.
        </p>
        <dl className="mt-3 grid grid-cols-2 gap-1 rounded-md border border-line p-3 tabular-nums">
          <dt className="text-ink/60">Mevcut bakiye</dt>
          <dd className="text-right font-bold">{formatNumber(member.balance)}</dd>
          <dt className="text-ink/60">Yeni bakiye</dt>
          <dd className="text-right font-extrabold text-gold">{formatNumber(next)}</dd>
        </dl>
      </ConfirmDialog>
    </form>
  );
}
