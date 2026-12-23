"use client";

import { Search, UserRound, X } from "lucide-react";
import { useState } from "react";
import { BalanceForm } from "@/components/admin/BalanceForm";
import { PageHeader, useApi, useDebounced } from "@/components/admin/common";
import { TransactionTable } from "@/components/admin/TransactionTable";
import { EmptyState, ErrorNote, Loading, Pagination } from "@/components/ui";
import { formatNumber } from "@/lib/format";
import type { MemberRow, Paged, TransactionsResponse } from "@/lib/types";

const PAGE_SIZE = 25;

export default function BalancePage() {
  const [search, setSearch] = useState("");
  const [member, setMember] = useState<MemberRow | null>(null);
  const [page, setPage] = useState(1);
  const q = useDebounced(search.trim(), 250);

  const found = useApi<Paged<MemberRow>>(
    member ? null : `/api/admin/members?${new URLSearchParams({ q, pageSize: "10", sort: "username", dir: "asc" })}`,
  );
  const history = useApi<TransactionsResponse>(`/api/admin/transactions?type=adjust&page=${page}&pageSize=${PAGE_SIZE}`);

  return (
    <>
      <PageHeader title="Bakiye İşlemleri" description="Üyelere eğlence kredisi yükleyin veya hatalı yüklemeyi düzeltin." />

      <div className="grid gap-4 xl:grid-cols-[360px_minmax(0,1fr)]">
        <section className="panel self-start p-4">
          {!member ? (
            <>
              <h2 className="eyebrow mb-2">1. Üye seçin</h2>
              <label className="relative block">
                <Search size={15} className="absolute top-1/2 left-3 -translate-y-1/2 text-ink/50" aria-hidden />
                <input
                  className="field !pl-9"
                  aria-label="Üye ara"
                  placeholder="Kullanıcı adı, isim veya telefon…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </label>
              {found.error && <p className="mt-2 text-sm text-alert">{found.error}</p>}
              {!found.data ? (
                !found.error && <Loading />
              ) : found.data.rows.length === 0 ? (
                <EmptyState title="Üye bulunamadı" text={q ? "Farklı bir arama deneyin." : "Henüz kayıtlı üye yok."} />
              ) : (
                <ul className="mt-2 max-h-[420px] divide-y divide-line/50 overflow-y-auto">
                  {found.data.rows.map((m) => (
                    <li key={m.id}>
                      <button
                        type="button"
                        className="flex w-full items-center justify-between gap-2 px-2 py-2 text-left hover:bg-gold/10"
                        onClick={() => setMember(m)}
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-extrabold text-gold">{m.username}</span>
                          <span className="block truncate text-xs text-ink/55">{m.fullName}</span>
                        </span>
                        <span className="text-sm font-bold tabular-nums">{formatNumber(m.balance)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <>
              <div className="mb-4 flex items-center gap-3 rounded-lg border border-gold/60 bg-gold/10 p-3">
                <UserRound size={22} className="text-gold" aria-hidden />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-extrabold text-gold">{member.username}</div>
                  <div className="truncate text-xs text-ink/60">{member.fullName}</div>
                </div>
                <div className="text-right">
                  <div className="text-xl font-black tabular-nums">{formatNumber(member.balance)}</div>
                  <div className="text-[11px] text-ink/55">kredi</div>
                </div>
                <button type="button" aria-label="Üye seçimini kaldır" className="text-ink/60 hover:text-gold" onClick={() => setMember(null)}>
                  <X size={18} />
                </button>
              </div>
              <h2 className="eyebrow mb-2">2. İşlem</h2>
              <BalanceForm
                key={member.id}
                member={member}
                onDone={(balance) => {
                  setMember({ ...member, balance });
                  setPage(1);
                  history.reload();
                }}
              />
            </>
          )}
        </section>

        <section className="panel min-w-0 self-start overflow-hidden">
          <h2 className="border-b border-line px-3 py-2 text-sm font-extrabold text-gold">Son Bakiye İşlemleri</h2>
          {history.error && <ErrorNote message={history.error} onRetry={history.reload} />}
          <div className="table-wrap">
            <TransactionTable rows={history.data?.rows ?? null} dimmed={history.loading && !!history.data} emptyText="Henüz bakiye yükleme veya düşüm yapılmadı." />
          </div>
          {history.data && <Pagination page={page} pageSize={PAGE_SIZE} total={history.data.total} onPage={setPage} />}
        </section>
      </div>
    </>
  );
}
