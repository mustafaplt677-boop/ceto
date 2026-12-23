"use client";

import { Drawer, EmptyState, ErrorNote, Loading } from "@/components/ui";
import { COLS } from "@/lib/constants";
import { formatDateTime, formatNumber, formatSigned } from "@/lib/format";
import type { RoundDetail } from "@/lib/types";
import { RoundStatus, useApi } from "./common";

/** Who bought which squares in a round, with a miniature of the round's board. */
export function RoundDrawer({ id, onClose }: { id: number; onClose: () => void }) {
  const { data, error, reload } = useApi<RoundDetail>(`/api/admin/rounds/${id}`);
  const round = data?.round;
  const sold = new Set(data?.buyers.flatMap((b) => b.cells));

  return (
    <Drawer open onClose={onClose} title={`El #${id}`} subtitle={round ? formatDateTime(round.startedAt, true) : undefined}>
      {error && <ErrorNote message={error} onRetry={reload} />}
      {!data || !round ? (
        !error && <Loading />
      ) : (
        <div className="space-y-4">
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {[
              ["Durum", <RoundStatus key="s" round={round} />],
              ["Çıkan kare", round.winningCell ? <span className="text-alert">{round.winningCell}</span> : "—"],
              ["Kazanan", round.winner ?? (round.status === "drawn" ? "Yok" : "—")],
              ["Satılan kare", `${formatNumber(round.soldCount)} / ${formatNumber(round.capacity)}`],
              ["Satış / Ödül", `${formatNumber(round.sales)} / ${formatNumber(round.payout)}`],
              ["Kasa farkı", <span key="d" className={round.difference < 0 ? "text-alert" : ""}>{formatSigned(round.difference)}</span>],
            ].map(([label, value]) => (
              <div key={label as string} className="rounded-md border border-line bg-black px-3 py-2">
                <dt className="text-[10px] font-bold uppercase text-ink/50">{label}</dt>
                <dd className="font-extrabold text-gold">{value}</dd>
              </div>
            ))}
          </dl>

          <div>
            <h3 className="eyebrow mb-2">Tablo görünümü ({formatNumber(round.capacity)} kare)</h3>
            <div
              className="grid gap-px rounded-md border border-line bg-black p-1"
              style={{ gridTemplateColumns: `repeat(${Math.min(COLS, Math.max(1, round.capacity))}, minmax(0, 1fr))` }}
              aria-hidden
            >
              {Array.from({ length: round.capacity }, (_, i) => (
                <span
                  key={i}
                  title={`Kare ${i + 1}`}
                  className={`aspect-square ${round.winningCell === i + 1 ? "bg-alert ring-2 ring-alert" : sold.has(i + 1) ? "bg-gold" : "bg-[#1d1d1d]"}`}
                />
              ))}
            </div>
          </div>

          <div>
            <h3 className="eyebrow mb-2">Alıcılar ({data.buyers.length})</h3>
            {data.buyers.length === 0 ? (
              <EmptyState title="Satış yok" text="Bu elde hiç kare alınmadı." />
            ) : (
              <ul className="space-y-2">
                {data.buyers.map((buyer) => (
                  <li key={buyer.userId} className="rounded-md border border-line p-3">
                    <div className="flex items-baseline justify-between gap-2 text-sm">
                      <span className="truncate">
                        <strong className="text-gold">{buyer.username}</strong>
                        <span className="ml-2 text-xs text-ink/55">{buyer.fullName}</span>
                      </span>
                      <span className="shrink-0 text-xs font-bold tabular-nums">
                        {buyer.cells.length} kare · {formatNumber(buyer.spent)} kredi
                      </span>
                    </div>
                    <div className="mt-2 flex max-h-28 flex-wrap gap-1 overflow-y-auto">
                      {buyer.cells.map((cell) => (
                        <span
                          key={cell}
                          className={`rounded px-1.5 py-px text-[11px] font-bold tabular-nums ${
                            cell === round.winningCell ? "bg-alert text-white" : "border border-line text-ink/85"
                          }`}
                        >
                          {cell}
                        </span>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </Drawer>
  );
}
