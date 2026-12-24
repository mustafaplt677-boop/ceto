"use client";

import { Search, Trophy } from "lucide-react";
import { useState } from "react";
import { PageHeader, useApi, useDebounced } from "@/components/admin/common";
import { Badge, EmptyState, ErrorNote, Pagination, TableSkeleton } from "@/components/ui";
import { useRealtime } from "@/components/useRealtime";
import { formatDateTime, formatNumber } from "@/lib/format";
import { PAYOUT_PLACE_LABELS } from "@/lib/payouts";
import type { Paged, WinnerRow } from "@/lib/types";

export default function WinnersPage() {
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const q = useDebounced(search.trim());

  const query = new URLSearchParams({ q, from, to, page: String(page), pageSize: String(pageSize) });
  const { data, error, loading, reload } = useApi<Paged<WinnerRow>>(`/api/admin/winners?${query}`, 10_000);
  useRealtime("admin", "refresh", reload);

  const invalidRange = from !== "" && to !== "" && from > to;
  const filtered = q !== "" || from !== "" || to !== "";

  return (
    <>
      <PageHeader
        title="Kazananlar"
        description="Çekiliş sonucu ödül kazanan oyuncular ve teselli ödemeleri; her ödeme satırı kendi karesi ve tutarıyla listelenir. Kullanıcı adı veya el numarasıyla arayın, tarih aralığına göre filtreleyin."
      />

      <div className="panel overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <label className="relative min-w-52 flex-1">
            <Search size={15} className="absolute top-1/2 left-3 -translate-y-1/2 text-ink/50" aria-hidden />
            <input
              className="field !pl-9"
              aria-label="Kazanan ara"
              placeholder="Kullanıcı adı, isim veya el no ara…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </label>
          <label className="flex items-center gap-2 text-xs font-bold text-ink/60">
            Başlangıç
            <input
              type="date"
              className="field w-auto"
              aria-label="Başlangıç tarihi"
              value={from}
              max={to || undefined}
              onChange={(e) => {
                setFrom(e.target.value);
                setPage(1);
              }}
            />
          </label>
          <label className="flex items-center gap-2 text-xs font-bold text-ink/60">
            Bitiş
            <input
              type="date"
              className="field w-auto"
              aria-label="Bitiş tarihi"
              value={to}
              min={from || undefined}
              onChange={(e) => {
                setTo(e.target.value);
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
                setFrom("");
                setTo("");
                setPage(1);
              }}
            >
              Temizle
            </button>
          )}
        </div>

        {invalidRange && (
          <div className="border-b border-line px-3 py-2 text-xs font-semibold text-[#ff928b]">
            Başlangıç tarihi bitiş tarihinden sonra olamaz.
          </div>
        )}
        {error && <ErrorNote message={error} onRetry={reload} />}

        <div className="table-wrap">
          <table className={`tbl ${loading && data ? "opacity-50" : ""}`}>
            <thead>
              <tr>
                <th>El No</th>
                <th>Oyuncu / Derece</th>
                <th>Kare</th>
                <th className="!text-right">Ödül</th>
                <th>Tarih</th>
              </tr>
            </thead>
            <tbody>
              {!data ? (
                <TableSkeleton cols={5} />
              ) : (
                data.rows.map((row, index) => (
                  <tr key={`${row.roundId}-${row.userId}-${row.place ?? "legacy"}-${row.winningCell}-${index}`}>
                    <td className="font-extrabold text-gold tabular-nums">#{row.roundId}</td>
                    <td>
                      <div className="font-extrabold text-gold">{row.username}</div>
                      {row.place && (
                        <div className="text-[11px] font-bold text-ink/60">{PAYOUT_PLACE_LABELS[row.place]}</div>
                      )}
                    </td>
                    <td>
                      <Badge tone={row.place && row.place !== "full" ? "gold" : "alert"}>
                        {row.winningCell > 0 ? `Kare ${row.winningCell}` : "—"}
                      </Badge>
                    </td>
                    <td className="num font-extrabold text-gold">{formatNumber(row.prize)}</td>
                    <td className="whitespace-nowrap text-ink/75 tabular-nums">{formatDateTime(row.drawnAt, true)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          {data && data.rows.length === 0 && (
            <EmptyState
              icon={<Trophy size={22} />}
              title={filtered ? "Eşleşen kazanan kaydı yok" : "Henüz kazanan yok"}
              text={filtered ? "Arama veya tarih filtresini değiştirin." : "Çekilişler tamamlandıkça kazananlar burada listelenecek."}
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
    </>
  );
}
