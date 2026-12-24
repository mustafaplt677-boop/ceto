"use client";

import { ArrowDown, ArrowUp, Coins, RefreshCw, Trophy, Wallet } from "lucide-react";
import { useState, type ReactNode } from "react";
import { PageHeader, useApi } from "@/components/admin/common";
import { Badge, EmptyState, ErrorNote, Pagination, TableSkeleton } from "@/components/ui";
import { useRealtime } from "@/components/useRealtime";
import { formatDateTime, formatNumber, formatSigned } from "@/lib/format";
import { consolationPayouts, PAYOUT_PLACE_LABELS } from "@/lib/payouts";
import type { CashData, CashMovementRow } from "@/lib/types";

function SummaryCard({
  icon,
  label,
  value,
  sub,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <div className="panel p-4">
      <div className="eyebrow flex items-center gap-1.5">
        <span className="text-gold">{icon}</span>
        {label}
      </div>
      <div className="mt-1.5 text-xl font-black text-gold tabular-nums sm:text-2xl">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-ink/55">{sub}</div>}
    </div>
  );
}

function ResultBadge({ row }: { row: CashMovementRow }) {
  if (row.status === "cancelled") return <Badge tone="alert">İptal · iade edildi</Badge>;
  if (row.outcome === "consolation") {
    const lines = consolationPayouts(row.payouts);
    return (
      <span className="flex flex-col items-start gap-0.5">
        <Badge tone="gold">Tam isabet yok · Teselli ödendi{row.winningCell ? ` · Kare ${row.winningCell}` : ""}</Badge>
        <span className="text-[11px] font-bold text-ink/60">Çekilen kare {row.winningCell} · En yakın tahminler</span>
        {lines.map((payout, index) => (
          <span
            key={`${payout.place}-${payout.cell}-${payout.username}-${index}`}
            className="text-[11px] text-ink/75 tabular-nums"
          >
            <span className="font-extrabold text-gold">{PAYOUT_PLACE_LABELS[payout.place]}</span> {payout.username} ·
            Kare {payout.cell} · {formatNumber(payout.amount)} kredi
          </span>
        ))}
        {row.algorithmic && (
          <span className="text-[11px] text-ink/55 tabular-nums">
            %{row.lucky1Percentage ?? 0} 1. talihli · %{row.lucky2Percentage ?? 0} 2. talihli · %
            {row.lucky3Percentage ?? 0} 3. talihli · %{row.noWinnerHousePercentage ?? 0} kasa · %
            {row.noWinnerCarryPercentage ?? 0} havuz
          </span>
        )}
      </span>
    );
  }
  if (row.outcome === "winner" || row.winner) {
    return (
      <span className="flex flex-col items-start gap-0.5">
        <Badge tone="gold">Ödül ödendi{row.winningCell ? ` · Kare ${row.winningCell}` : ""}</Badge>
        <span className="text-xs font-bold text-ink/75">{row.winner}</span>
        {row.algorithmic && row.winnerPercentage !== null && (
          <span className="text-[11px] text-ink/55 tabular-nums">
            %{row.winnerPercentage} kazanan · %{row.housePercentage ?? 0} kasa · %{row.carryPercentage ?? 0} havuz
          </span>
        )}
      </span>
    );
  }
  return (
    <span className="flex flex-col items-start gap-0.5">
      <Badge tone="muted">Kazanan yok · kasa + havuz payı</Badge>
      {row.algorithmic && row.noWinnerHousePercentage !== null && (
        <span className="text-[11px] text-ink/55 tabular-nums">
          %{row.noWinnerHousePercentage} kasa · %{row.noWinnerCarryPercentage ?? 0} havuz
        </span>
      )}
    </span>
  );
}

function netClass(net: number) {
  if (net > 0) return "text-gold";
  if (net < 0) return "text-[#ff928b]";
  return "text-ink/50";
}

export default function CashPage() {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const query = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  const { data, error, loading, reload } = useApi<CashData>(`/api/admin/cash?${query}`, 10_000);
  useRealtime("admin", "refresh", reload);
  const summary = data?.summary;

  return (
    <>
      <PageHeader
        title="Kasa Hesabı"
        description="Kare satış gelirleri, iptal iadeleri, ödül dağıtım algoritmasına göre ödenen ödüller, kasa payı ve ödül havuzu payı; kasa ile ödül havuzu ayrı takip edilir, el bazında hareketler listelenir."
        actions={
          <button type="button" className="btn btn-outline btn-sm" onClick={reload} disabled={loading}>
            <RefreshCw size={14} className={loading ? "animate-spin" : undefined} /> Yenile
          </button>
        }
      />

      {error && !data && (
        <div className="panel mb-4 overflow-hidden">
          <ErrorNote message={error} onRetry={reload} />
        </div>
      )}

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-5">
        <SummaryCard
          icon={<Wallet size={14} aria-hidden />}
          label="Kasa Bakiyesi"
          value={summary ? `${formatNumber(summary.balance)} kredi` : "—"}
          sub="Gelir − iadeler − ödüller − ödül havuzu"
        />
        <SummaryCard
          icon={<Coins size={14} aria-hidden />}
          label="Ödül Havuzu"
          value={summary ? `${formatNumber(summary.prizePool)} kredi` : "—"}
          sub="Sonraki elin dağıtım tabanına eklenir"
        />
        <SummaryCard
          icon={<ArrowUp size={14} aria-hidden />}
          label="Toplam Gelir (Satışlar)"
          value={summary ? `${formatNumber(summary.totalSales)} kredi` : "—"}
          sub={summary ? `${formatNumber(summary.totalRounds)} sonuçlanan el · ${formatNumber(summary.lostRounds)} kazanansız` : undefined}
        />
        <SummaryCard
          icon={<ArrowDown size={14} aria-hidden />}
          label="İade Edilen"
          value={summary ? `${formatNumber(summary.totalRefunds)} kredi` : "—"}
          sub={summary ? `${formatNumber(summary.cancelledRounds)} iptal edilen el` : undefined}
        />
        <SummaryCard
          icon={<Trophy size={14} aria-hidden />}
          label="Ödenen Ödül"
          value={summary ? `${formatNumber(summary.totalPrizes)} kredi` : "—"}
          sub={summary ? `${formatNumber(summary.paidRounds)} kez ödül ödendi` : undefined}
        />
      </div>

      {summary?.openRound && (
        <p className="mb-4 rounded-md border border-line bg-panel px-3 py-2 text-xs text-ink/70">
          Devam eden el <strong className="text-gold">#{summary.openRound.id}</strong>:{" "}
          {formatNumber(summary.openRound.soldCount)} kare · {formatNumber(summary.openRound.sales)} kredi toplandı.{" "}
          {summary.openRound.sales > 0
            ? "El sonuçlandığında satış + ödül havuzu tabanı üzerinden dağıtım yapılır: kazanan ödülü, kasa payı ve ödül havuzu payı burada ayrı satırlar olarak görünür."
            : "Henüz satış yok."}
        </p>
      )}

      <div className="panel overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div>
            <h2 className="text-sm font-extrabold text-gold">Kasa Hareketleri</h2>
            <p className="text-xs text-ink/55">Sonuçlanan eller: satış geliri, iade, ödenen ödül, kasa neti (kasa payı) ve ödül havuzu payı</p>
          </div>
          {error && data && <span className="text-xs font-semibold text-[#ff928b]">Yenilenemedi: {error}</span>}
        </div>

        <div className="table-wrap">
          <table className={`tbl ${loading && data ? "opacity-50" : ""}`}>
            <thead>
              <tr>
                <th>El No</th>
                <th>Sonuç</th>
                <th className="!text-right">Kare</th>
                <th className="!text-right">Gelir</th>
                <th className="!text-right">İade</th>
                <th className="!text-right">Ödül</th>
                <th className="!text-right">Kasa Net</th>
                <th className="!text-right">Havuz Payı</th>
                <th>Tarih</th>
              </tr>
            </thead>
            <tbody>
              {!data ? (
                <TableSkeleton cols={9} />
              ) : (
                data.rows.map((row) => (
                  <tr key={row.roundId}>
                    <td className="font-extrabold text-gold tabular-nums">#{row.roundId}</td>
                    <td>
                      <ResultBadge row={row} />
                    </td>
                    <td className="num text-ink/75">{formatNumber(row.soldCount)}</td>
                    <td className="num font-bold text-gold">{formatSigned(row.sales)}</td>
                    <td className="num text-ink/75">{row.refunds > 0 ? `−${formatNumber(row.refunds)}` : "—"}</td>
                    <td className="num text-ink/75">{row.prize > 0 ? `−${formatNumber(row.prize)}` : "—"}</td>
                    <td className={`num font-extrabold ${netClass(row.net)}`}>{formatSigned(row.net)}</td>
                    <td className="num text-ink/75">
                      {row.algorithmic ? (
                        <span className="flex flex-col items-end">
                          <span className={`font-bold ${row.carry > 0 ? "text-gold" : "text-ink/50"}`}>
                            {row.carry > 0 ? `+${formatNumber(row.carry)}` : "—"}
                          </span>
                          {row.poolBefore > 0 && (
                            <span className="text-[11px] text-ink/50">önceki havuz: {formatNumber(row.poolBefore)}</span>
                          )}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="whitespace-nowrap text-ink/75 tabular-nums">{formatDateTime(row.endedAt, true)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          {data && data.rows.length === 0 && (
            <EmptyState
              icon={<Coins size={22} />}
              title="Henüz kasa hareketi yok"
              text="El sonuçlandıkça gelir, iade, ödül, kasa payı ve havuz payı satırları burada listelenecek."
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
