"use client";

import { Download } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { PageHeader, useApi, useDebounced } from "@/components/admin/common";
import { TransactionTable } from "@/components/admin/TransactionTable";
import { ErrorNote, Loading, Pagination } from "@/components/ui";
import { TX_TYPES } from "@/lib/constants";
import { formatNumber, formatSigned } from "@/lib/format";
import type { TransactionsResponse } from "@/lib/types";

function History() {
  const initialMember = useSearchParams().get("uye") ?? "";
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [member, setMember] = useState(initialMember);
  const [type, setType] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const memberQuery = useDebounced(member.trim());

  const filters = new URLSearchParams();
  if (from) filters.set("from", from);
  if (to) filters.set("to", to);
  if (memberQuery) filters.set("member", memberQuery);
  if (type) filters.set("type", type);
  const query = filters.toString();

  const { data, error, loading, reload } = useApi<TransactionsResponse>(
    `/api/admin/transactions?${query}&page=${page}&pageSize=${pageSize}`,
  );
  const invalidRange = from && to && from > to;

  function update(setter: (value: string) => void) {
    return (e: { target: { value: string } }) => {
      setter(e.target.value);
      setPage(1);
    };
  }

  return (
    <>
      <PageHeader
        title="İşlem Geçmişi"
        description="Tüm kredi hareketleri ve hesap işlemleri."
        actions={
          data && data.total > 0 ? (
            <a className="btn btn-gold" href={`/api/admin/transactions?${query}&format=csv`} download>
              <Download size={15} /> CSV Dışa Aktar
            </a>
          ) : (
            <button type="button" className="btn btn-gold" disabled>
              <Download size={15} /> CSV Dışa Aktar
            </button>
          )
        }
      />

      <div className="panel overflow-hidden">
        <div className="grid gap-2 border-b border-line p-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1.4fr_1.2fr_auto] lg:items-end">
          <label>
            <span className="field-label">Başlangıç tarihi</span>
            <input type="date" className="field" value={from} max={to || undefined} onChange={update(setFrom)} />
          </label>
          <label>
            <span className="field-label">Bitiş tarihi</span>
            <input type="date" className="field" value={to} min={from || undefined} onChange={update(setTo)} />
          </label>
          <label>
            <span className="field-label">Üye</span>
            <input className="field" placeholder="Kullanıcı adı veya isim" value={member} onChange={update(setMember)} />
          </label>
          <label>
            <span className="field-label">İşlem türü</span>
            <select className="field" value={type} onChange={update(setType)}>
              <option value="">Tümü</option>
              {Object.entries(TX_TYPES).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="btn btn-outline"
            disabled={!from && !to && !member && !type}
            onClick={() => {
              setFrom("");
              setTo("");
              setMember("");
              setType("");
              setPage(1);
            }}
          >
            Temizle
          </button>
        </div>

        {invalidRange && <ErrorNote message="Başlangıç tarihi bitiş tarihinden sonra olamaz." />}
        {error && <ErrorNote message={error} onRetry={reload} />}

        {data && (
          <div className="flex flex-wrap gap-x-5 gap-y-1 border-b border-line px-3 py-2 text-xs font-semibold text-ink/70 tabular-nums">
            <span>
              Kayıt: <strong className="text-gold">{formatNumber(data.total)}</strong>
            </span>
            <span>
              Kredi girişi: <strong className="text-gold">{formatSigned(data.credit)}</strong>
            </span>
            <span>
              Kredi çıkışı: <strong className="text-ink">{formatSigned(data.debit)}</strong>
            </span>
          </div>
        )}

        <div className="table-wrap">
          <TransactionTable rows={data?.rows ?? null} dimmed={loading && !!data} />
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
    </>
  );
}

export default function HistoryPage() {
  return (
    <Suspense fallback={<Loading />}>
      <History />
    </Suspense>
  );
}
