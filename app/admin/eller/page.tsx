"use client";

import { Dices, Search } from "lucide-react";
import { useState } from "react";
import { PageHeader, RoundStatus, useApi, useDebounced } from "@/components/admin/common";
import { RoundDrawer } from "@/components/admin/RoundDrawer";
import { EmptyState, ErrorNote, Pagination, TableSkeleton } from "@/components/ui";
import { formatDateTime, formatNumber, formatSigned } from "@/lib/format";
import type { Paged, RoundRow } from "@/lib/types";

export default function RoundsPage() {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [selected, setSelected] = useState<number | null>(null);
  const q = useDebounced(search);

  const params = new URLSearchParams({ q, filter, page: String(page), pageSize: String(pageSize) });
  // The first page refreshes by itself so that the running round stays current.
  const { data, error, loading, reload } = useApi<Paged<RoundRow>>(`/api/admin/rounds?${params}`, page === 1 ? 5000 : 0);

  return (
    <>
      <PageHeader title="Eller ve Satışlar" description="Kimin hangi kareleri aldığını görmek için bir ele tıklayın." />

      <div className="panel overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <label className="relative min-w-44 flex-1 sm:max-w-64">
            <Search size={15} className="absolute top-1/2 left-3 -translate-y-1/2 text-ink/50" aria-hidden />
            <input
              className="field !pl-9"
              inputMode="numeric"
              aria-label="El numarası ara"
              placeholder="El numarası ara…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value.replace(/\D/g, "").slice(0, 9));
                setPage(1);
              }}
            />
          </label>
          <select
            aria-label="El filtresi"
            className="field !w-auto"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">Tüm eller</option>
            <option value="sold">Satış yapılanlar</option>
            <option value="winner">Kazananı olanlar</option>
          </select>
        </div>

        {error && <ErrorNote message={error} onRetry={reload} />}

        <div className="table-wrap">
          <table className={`tbl ${loading && data ? "opacity-50" : ""}`}>
            <thead>
              <tr>
                <th>El No</th>
                <th>Başlangıç</th>
                <th>Durum</th>
                <th className="!text-right">Çıkan kare</th>
                <th>Kazanan</th>
                <th className="!text-right">Satılan kare</th>
                <th className="!text-right">Satış</th>
                <th className="!text-right">Ödül</th>
                <th className="!text-right">Kasa farkı</th>
              </tr>
            </thead>
            <tbody>
              {!data ? (
                <TableSkeleton cols={9} />
              ) : (
                data.rows.map((r) => (
                  <tr
                    key={r.id}
                    data-clickable
                    data-selected={selected === r.id || undefined}
                    tabIndex={0}
                    onClick={() => setSelected(r.id)}
                    onKeyDown={(e) => e.key === "Enter" && setSelected(r.id)}
                  >
                    <td className="font-extrabold text-gold tabular-nums">#{r.id}</td>
                    <td className="text-ink/75 tabular-nums">{formatDateTime(r.startedAt, true)}</td>
                    <td>
                      <RoundStatus round={r} />
                    </td>
                    <td className="num font-extrabold text-alert">{r.winningCell ?? "—"}</td>
                    <td className={r.winner ? "font-bold text-gold" : "text-ink/45"}>
                      {r.winner ?? (r.status === "drawn" ? "Kazanan yok" : "—")}
                    </td>
                    <td className="num">{formatNumber(r.soldCount)}</td>
                    <td className="num">{formatNumber(r.sales)}</td>
                    <td className="num">{formatNumber(r.payout)}</td>
                    <td className={`num font-extrabold ${r.difference < 0 ? "text-alert" : r.difference > 0 ? "text-gold" : "text-ink/40"}`}>
                      {formatSigned(r.difference)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          {data && data.rows.length === 0 && (
            <EmptyState
              icon={<Dices size={22} />}
              title="El bulunamadı"
              text={q || filter !== "all" ? "Arama veya filtreyi değiştirin." : "Turlar başlatıldığında eller burada listelenecek."}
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

      {selected !== null && <RoundDrawer key={selected} id={selected} onClose={() => setSelected(null)} />}
    </>
  );
}
