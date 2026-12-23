"use client";

import { Badge, EmptyState, TableSkeleton } from "@/components/ui";
import { actorLabel, TX_TYPES, type TxType } from "@/lib/constants";
import { formatDateTime, formatNumber, formatSigned } from "@/lib/format";
import type { TxRow } from "@/lib/types";

const TONES: Record<TxType, "gold" | "muted" | "alert"> = {
  load: "gold",
  deduct: "muted",
  purchase: "muted",
  prize: "alert",
  refund: "gold",
  payment: "gold",
  withdraw: "muted",
  password_reset: "muted",
  status_change: "muted",
};

export function TransactionTable({
  rows,
  compact = false,
  dimmed = false,
  emptyText = "Seçili filtrelere uyan işlem bulunmuyor.",
}: {
  /** null while loading */
  rows: TxRow[] | null;
  /** Compact layout for the member detail panel: no member / admin columns. */
  compact?: boolean;
  dimmed?: boolean;
  emptyText?: string;
}) {
  if (rows && rows.length === 0) return <EmptyState title="İşlem yok" text={emptyText} />;
  return (
    <table className={`tbl ${dimmed ? "opacity-50" : ""}`}>
      <thead>
        <tr>
          <th>Tarih</th>
          {!compact && <th>Üye</th>}
          <th>İşlem</th>
          <th className="!text-right">Tutar</th>
          <th className="!text-right">Bakiye</th>
          <th>El / Kare</th>
          {!compact && <th>Yapan</th>}
          <th>Not</th>
        </tr>
      </thead>
      <tbody>
        {!rows ? (
          <TableSkeleton cols={compact ? 6 : 8} />
        ) : (
          rows.map((row) => (
            <tr key={row.id}>
              <td className="tabular-nums text-ink/75">{formatDateTime(row.createdAt, true)}</td>
              {!compact && (
                <td>
                  <span className="font-bold text-gold">{row.username}</span>
                </td>
              )}
              <td>
                <Badge tone={TONES[row.type]}>{TX_TYPES[row.type]}</Badge>
              </td>
              <td className={`num font-extrabold ${row.amount > 0 ? "text-gold" : row.amount < 0 ? "text-ink/70" : "text-ink/40"}`}>
                {formatSigned(row.amount)}
              </td>
              <td className="num">{formatNumber(row.balanceAfter)}</td>
              <td className="tabular-nums text-ink/75">
                {row.roundId ? `#${row.roundId} / ${row.cell}` : "—"}
              </td>
              {!compact && <td className="text-ink/75">{actorLabel(row.type, row.actor)}</td>}
              <td className="max-w-56 truncate text-ink/75" title={row.note ?? undefined}>
                {row.note ?? "—"}
              </td>
            </tr>
          ))
        )}
      </tbody>
    </table>
  );
}
