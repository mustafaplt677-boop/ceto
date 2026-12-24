"use client";

import { ArrowRight, Banknote, Search } from "lucide-react";
import { useState } from "react";
import { PageHeader, useApi, useDebounced } from "@/components/admin/common";
import { useToast } from "@/components/providers";
import { Badge, ConfirmDialog, Drawer, EmptyState, ErrorNote, Pagination, Spinner, TableSkeleton } from "@/components/ui";
import { useRealtime } from "@/components/useRealtime";
import { api } from "@/lib/client";
import { PAYMENT_STATUS_LABELS, WITHDRAW_MODES, type PaymentStatus } from "@/lib/constants";
import { formatDateTime, formatNumber } from "@/lib/format";
import type { WithdrawalRequestRow, WithdrawalsResponse } from "@/lib/types";

const TABS: { key: "pending" | "approved" | "rejected" | "all"; label: string }[] = [
  { key: "pending", label: "Bekleyen" },
  { key: "approved", label: "Onaylanan" },
  { key: "rejected", label: "Reddedilen" },
  { key: "all", label: "Tümü" },
];

function statusTone(status: PaymentStatus) {
  if (status === "approved") return "gold" as const;
  if (status === "rejected") return "alert" as const;
  return "muted" as const;
}

export default function WithdrawalsPage() {
  const toast = useToast();
  const [status, setStatus] = useState<"pending" | "approved" | "rejected" | "all">("pending");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const q = useDebounced(search.trim());

  const params = new URLSearchParams({ status, q, page: String(page), pageSize: String(pageSize) });
  const { data, error, loading, reload } = useApi<WithdrawalsResponse>(`/api/admin/withdrawals?${params}`, 5000);
  useRealtime("admin", "refresh", reload);

  const [selected, setSelected] = useState<WithdrawalRequestRow | null>(null);
  const [note, setNote] = useState("");
  const [confirm, setConfirm] = useState<"approve" | "reject" | null>(null);
  const [busy, setBusy] = useState(false);

  function openRow(row: WithdrawalRequestRow) {
    setSelected(row);
    setNote("");
    setConfirm(null);
  }

  async function process(action: "approve" | "reject") {
    if (!selected) return;
    setBusy(true);
    try {
      await api(`/api/admin/withdrawals/${selected.id}`, { action, note: note.trim() || undefined });
      toast.success(
        action === "approve"
          ? `Çekim #${selected.id} onaylandı; ${formatNumber(selected.amount)} kredi üyenin bakiyesinden düşüldü.`
          : `Çekim #${selected.id} reddedildi.`,
      );
      setConfirm(null);
      setSelected(null);
      setNote("");
      reload();
    } catch (e) {
      toast.error((e as Error).message);
      setConfirm(null);
    } finally {
      setBusy(false);
    }
  }

  const counts = data?.counts;
  const allCount = counts ? counts.pending + counts.approved + counts.rejected : 0;
  const tabCount = (key: (typeof TABS)[number]["key"]) => {
    if (!counts) return null;
    if (key === "all") return allCount;
    return counts[key];
  };
  const filtered = q !== "";

  return (
    <>
      <PageHeader
        title="Çekim Talepleri"
        description="Üyelerin banka hesabına kredi çekme talepleri. Onaylanan talep üyenin bakiyesinden düşülür ve işlem geçmişine “Para Çekme” olarak yazılır; reddedilen talepte bakiye değişmez. Banka transferi yönetici tarafından yapılır."
      />

      <div className="panel overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <div className="flex flex-wrap gap-1" role="tablist" aria-label="Çekim talebi durumu">
            {TABS.map((tab) => {
              const active = status === tab.key;
              const count = tabCount(tab.key);
              return (
                <button
                  key={tab.key}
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
          <label className="relative min-w-48 flex-1">
            <Search size={15} className="absolute top-1/2 left-3 -translate-y-1/2 text-ink/50" aria-hidden />
            <input
              className="field !pl-9"
              aria-label="Çekim talebi ara"
              placeholder="Talep no, kullanıcı adı, isim, IBAN veya hesap sahibi ara…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </label>
          {filtered && (
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => {
                setSearch("");
                setPage(1);
              }}
            >
              Temizle
            </button>
          )}
        </div>

        {data && (
          <div className="flex flex-wrap gap-x-5 gap-y-1 border-b border-line px-3 py-2 text-xs font-semibold text-ink/70 tabular-nums">
            <span>
              Bekleyen: <strong className="text-gold">{formatNumber(counts?.pending ?? 0)}</strong>
            </span>
            <span>
              Onay bekleyen tutar: <strong className="text-gold">{formatNumber(data.pendingAmount)} kredi</strong>
            </span>
            <span>
              Onaylanan: <strong className="text-gold">{formatNumber(counts?.approved ?? 0)}</strong>
            </span>
            <span>
              Reddedilen: <strong className="text-ink">{formatNumber(counts?.rejected ?? 0)}</strong>
            </span>
            <span className="ml-auto">
              Çekim kapsamı: <strong className="text-gold">{WITHDRAW_MODES[data.mode]}</strong>
            </span>
          </div>
        )}

        {error && <ErrorNote message={error} onRetry={reload} />}

        <div className="table-wrap">
          <table className={`tbl ${loading && data ? "opacity-50" : ""}`}>
            <thead>
              <tr>
                <th>İşlem No</th>
                <th>Üye</th>
                <th className="!text-right">Tutar</th>
                <th>IBAN</th>
                <th>Hesap Sahibi</th>
                <th>Tarih</th>
                <th>Durum</th>
                <th aria-label="Detay" />
              </tr>
            </thead>
            <tbody>
              {!data ? (
                <TableSkeleton cols={8} />
              ) : (
                data.rows.map((row) => (
                  <tr key={row.id} data-clickable onClick={() => openRow(row)} onKeyDown={(e) => e.key === "Enter" && openRow(row)} tabIndex={0}>
                    <td className="font-extrabold text-gold tabular-nums">#{row.id}</td>
                    <td>
                      <div className="font-extrabold text-gold">{row.username}</div>
                      <div className="text-xs text-ink/60">{row.fullName}</div>
                    </td>
                    <td className="num font-extrabold">{formatNumber(row.amount)}</td>
                    <td className="max-w-48 truncate font-mono text-xs" title={row.iban}>
                      {row.iban}
                    </td>
                    <td className="max-w-40 truncate" title={row.accountHolder}>
                      {row.accountHolder}
                      {row.bankName ? <span className="block text-xs text-ink/55">{row.bankName}</span> : null}
                    </td>
                    <td className="whitespace-nowrap text-ink/75 tabular-nums">{formatDateTime(row.createdAt)}</td>
                    <td>
                      <Badge tone={statusTone(row.status)}>{PAYMENT_STATUS_LABELS[row.status]}</Badge>
                    </td>
                    <td className="text-ink/45">
                      <ArrowRight size={15} aria-hidden />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          {data && data.rows.length === 0 && (
            <EmptyState
              icon={<Banknote size={22} />}
              title={filtered ? "Eşleşen çekim talebi yok" : status === "pending" ? "Bekleyen çekim talebi yok" : "Bu durumda çekim talebi yok"}
              text={filtered ? "Arama ifadesini değiştirin." : "Üyeler para çekme talebi oluşturdukça burada listelenecek."}
            />
          )}
        </div>
        {data && (
          <Pagination
            page={page}
            pageSize={pageSize}
            total={data.total}
            onPage={setPage}
            onPageSize={(size) => {
              setPageSize(size);
              setPage(1);
            }}
          />
        )}
      </div>

      <Drawer
        open={selected !== null}
        onClose={() => {
          if (!busy) {
            setSelected(null);
            setConfirm(null);
          }
        }}
        title={selected ? `Çekim Talebi #${selected.id}` : "Çekim Talebi"}
        subtitle={selected ? `${selected.username} · ${formatDateTime(selected.createdAt, true)}` : undefined}
      >
        {selected && (
          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-lg border border-gold/60 bg-gold/10 px-4 py-3">
              <div>
                <div className="eyebrow">Çekim Tutarı</div>
                <div className="text-3xl font-black text-gold tabular-nums">
                  {formatNumber(selected.amount)} <span className="text-sm text-ink/60">kredi</span>
                </div>
              </div>
              <Badge tone={statusTone(selected.status)}>{PAYMENT_STATUS_LABELS[selected.status]}</Badge>
            </div>

            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              {[
                ["Üye", `${selected.username} (${selected.fullName})`],
                ["IBAN", selected.iban],
                ["Hesap sahibi", selected.accountHolder],
                ["Banka", selected.bankName || "—"],
                ["Üye notu", selected.note || "—"],
                ["Oluşturma", formatDateTime(selected.createdAt, true)],
                ["İşleyen yönetici", selected.processedByUsername || "—"],
                ["İşlem zamanı", selected.processedAt ? formatDateTime(selected.processedAt, true) : "—"],
                ["Onay sonrası bakiye", selected.balanceAfter !== null ? `${formatNumber(selected.balanceAfter)} kredi` : "—"],
                ["Yönetici notu", selected.adminNote || "—"],
              ].map(([label, value]) => (
                <div key={label} className={["IBAN", "Üye notu", "Yönetici notu"].includes(label) ? "col-span-2" : undefined}>
                  <dt className="text-[11px] font-bold uppercase text-ink/50">{label}</dt>
                  <dd className={`font-semibold break-words ${label === "IBAN" ? "font-mono text-xs select-all" : ""}`}>{value}</dd>
                </div>
              ))}
            </dl>

            {selected.status === "pending" ? (
              <div className="space-y-3 border-t border-line pt-4">
                <label className="block">
                  <span className="field-label">Yönetici notu (isteğe bağlı)</span>
                  <textarea
                    className="field min-h-20 resize-y"
                    maxLength={300}
                    placeholder="Üyeye gösterilecek not…"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </label>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn btn-gold flex-1" onClick={() => setConfirm("approve")} disabled={busy}>
                    Onayla ve Bakiyeden Düş
                  </button>
                  <button type="button" className="btn btn-danger flex-1" onClick={() => setConfirm("reject")} disabled={busy}>
                    Reddet
                  </button>
                </div>
                <p className="text-xs text-ink/55">
                  Onaylandığında {formatNumber(selected.amount)} kredi üyenin bakiyesinden düşülür ve işlem geçmişine “Para Çekme” olarak yazılır.
                  Banka hesabına transferi yönetici olarak siz yaparsınız. Aynı talep ikinci kez işlenemez.
                </p>
              </div>
            ) : (
              <p className="rounded-md border border-line bg-black px-3 py-2 text-sm text-ink/65">
                Bu talep {PAYMENT_STATUS_LABELS[selected.status].toLowerCase()} ve {selected.processedByUsername ?? "yönetici"} tarafından işlendi. Yeniden işlem yapılamaz.
              </p>
            )}
          </div>
        )}
      </Drawer>

      <ConfirmDialog
        open={confirm !== null && selected !== null}
        title={confirm === "approve" ? "Çekim Onaylansın mı?" : "Çekim Reddedilsin mi?"}
        confirmLabel={confirm === "approve" ? "Onayla" : "Reddet"}
        danger={confirm === "reject"}
        busy={busy}
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          if (confirm) void process(confirm);
        }}
      >
        {selected && confirm === "approve" && (
          <p>
            <strong className="text-gold">{selected.username}</strong> kullanıcısının <strong className="text-gold">{formatNumber(selected.amount)} kredi</strong> tutarındaki
            çekim talebi onaylanacak; tutar bakiyesinden düşülecek. IBAN: <span className="font-mono text-xs">{selected.iban}</span> —{" "}
            {selected.accountHolder}. Banka transferini yaptığınızdan emin olun.
          </p>
        )}
        {selected && confirm === "reject" && (
          <p>
            <strong className="text-gold">{selected.username}</strong> kullanıcısının {formatNumber(selected.amount)} kredi tutarındaki çekim talebi reddedilecek; bakiye değişmeyecek.
            {note.trim() && " Yönetici notu üyeye gösterilecek."}
          </p>
        )}
        {busy && (
          <p className="mt-2 flex items-center gap-2 text-xs text-ink/60">
            <Spinner size={13} /> İşleniyor…
          </p>
        )}
      </ConfirmDialog>
    </>
  );
}
