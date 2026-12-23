"use client";

import { ArrowDown, ArrowUp, ArrowUpDown, Search, Users } from "lucide-react";
import { useState } from "react";
import { MemberStatus, PageHeader, useApi, useDebounced } from "@/components/admin/common";
import { MemberDrawer } from "@/components/admin/MemberDrawer";
import { EmptyState, ErrorNote, Pagination, TableSkeleton } from "@/components/ui";
import { formatDateTime, formatNumber, formatPhone } from "@/lib/format";
import type { MemberRow, Paged } from "@/lib/types";

const COLUMNS = [
  { key: "username", label: "Kullanıcı adı" },
  { key: "fullName", label: "İsim soyisim" },
  { key: null, label: "Telefon" },
  { key: "balance", label: "Bakiye", numeric: true },
  { key: "tickets", label: "Kare", numeric: true },
  { key: "won", label: "Ödül", numeric: true },
  { key: "createdAt", label: "Kayıt" },
  { key: "lastLoginAt", label: "Son giriş" },
  { key: null, label: "Durum" },
] as const;

export default function MembersPage() {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [balance, setBalance] = useState("all");
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" }>({ key: "createdAt", dir: "desc" });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [selected, setSelected] = useState<number | null>(null);
  const q = useDebounced(search.trim());

  const params = new URLSearchParams({
    q,
    status,
    balance,
    sort: sort.key,
    dir: sort.dir,
    page: String(page),
    pageSize: String(pageSize),
  });
  const { data, error, loading, reload } = useApi<Paged<MemberRow>>(`/api/admin/members?${params}`);
  const filtered = q !== "" || status !== "all" || balance !== "all";

  function toggleSort(key: string) {
    const textual = key === "username" || key === "fullName";
    setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: textual ? "asc" : "desc" }));
    setPage(1);
  }

  function clearFilters() {
    setSearch("");
    setStatus("all");
    setBalance("all");
    setPage(1);
  }

  return (
    <>
      <PageHeader title="Üyeler" description="Detay için bir satıra tıklayın." />

      <div className="panel overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <label className="relative min-w-52 flex-1">
            <Search size={15} className="absolute top-1/2 left-3 -translate-y-1/2 text-ink/50" aria-hidden />
            <input
              className="field !pl-9"
              aria-label="Üye ara"
              placeholder="Kullanıcı adı, isim veya telefon ara…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </label>
          <select
            aria-label="Durum filtresi"
            className="field !w-auto"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">Tüm durumlar</option>
            <option value="active">Aktif</option>
            <option value="suspended">Dondurulmuş</option>
          </select>
          <select
            aria-label="Bakiye filtresi"
            className="field !w-auto"
            value={balance}
            onChange={(e) => {
              setBalance(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">Tüm bakiyeler</option>
            <option value="positive">Bakiyesi olan</option>
            <option value="zero">Bakiyesi sıfır</option>
          </select>
          {filtered && (
            <button type="button" className="btn btn-outline btn-sm" onClick={clearFilters}>
              Temizle
            </button>
          )}
        </div>

        {error && <ErrorNote message={error} onRetry={reload} />}

        <div className="table-wrap">
          <table className={`tbl ${loading && data ? "opacity-50" : ""}`}>
            <thead>
              <tr>
                {COLUMNS.map((column) => (
                  <th
                    key={column.label}
                    className={"numeric" in column ? "!text-right" : undefined}
                    aria-sort={column.key && sort.key === column.key ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
                  >
                    {column.key ? (
                      <button type="button" className="inline-flex items-center gap-1 font-extrabold uppercase" onClick={() => toggleSort(column.key)}>
                        {column.label}
                        {sort.key !== column.key ? (
                          <ArrowUpDown size={11} className="opacity-40" />
                        ) : sort.dir === "asc" ? (
                          <ArrowUp size={12} />
                        ) : (
                          <ArrowDown size={12} />
                        )}
                      </button>
                    ) : (
                      column.label
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {!data ? (
                <TableSkeleton cols={COLUMNS.length} />
              ) : (
                data.rows.map((m) => (
                  <tr
                    key={m.id}
                    data-clickable
                    data-selected={selected === m.id || undefined}
                    tabIndex={0}
                    onClick={() => setSelected(m.id)}
                    onKeyDown={(e) => e.key === "Enter" && setSelected(m.id)}
                  >
                    <td className="font-extrabold text-gold">{m.username}</td>
                    <td>{m.fullName}</td>
                    <td className="text-ink/75 tabular-nums">{formatPhone(m.phone)}</td>
                    <td className="num font-extrabold">{formatNumber(m.balance)}</td>
                    <td className="num">{formatNumber(m.tickets)}</td>
                    <td className="num">{formatNumber(m.won)}</td>
                    <td className="text-ink/75 tabular-nums">{formatDateTime(m.createdAt)}</td>
                    <td className="text-ink/75 tabular-nums">{formatDateTime(m.lastLoginAt)}</td>
                    <td>
                      <MemberStatus status={m.status} />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          {data && data.rows.length === 0 && (
            <EmptyState
              icon={<Users size={22} />}
              title={filtered ? "Eşleşen üye yok" : "Henüz üye yok"}
              text={filtered ? "Arama veya filtreleri değiştirin." : "Üyeler kayıt oldukça burada listelenecek."}
              action={
                filtered ? (
                  <button type="button" className="btn btn-outline btn-sm" onClick={clearFilters}>
                    Filtreleri temizle
                  </button>
                ) : undefined
              }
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

      {selected !== null && (
        <MemberDrawer key={selected} id={selected} onClose={() => setSelected(null)} onChanged={reload} />
      )}
    </>
  );
}
