import { handle, pageParams, requireAdmin } from "@/lib/api";
import { actorLabel, TX_TYPES } from "@/lib/constants";
import { formatDateTime, istanbulDay } from "@/lib/format";
import { listTransactions, transactionFilter, transactionTotals } from "@/lib/queries";

export const dynamic = "force-dynamic";

const CSV_LIMIT = 100_000;

function csvCell(value: string | number | null) {
  let out = value === null ? "" : String(value);
  // Stop spreadsheet programs from treating user-supplied text as a formula.
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(out)) out = `'${out}`;
  return /[";\n\r]/.test(out) ? `"${out.replace(/"/g, '""')}"` : out;
}

/** Paged history as JSON, or the whole filtered set as CSV with ?format=csv. */
export async function GET(request: Request) {
  return handle(async () => {
    await requireAdmin();
    const params = new URL(request.url).searchParams;
    const where = transactionFilter(params);

    if (params.get("format") === "csv") {
      const rows = await listTransactions(where, CSV_LIMIT);
      const header = [
        "İşlem No",
        "Tarih",
        "Kullanıcı Adı",
        "İsim Soyisim",
        "İşlem Türü",
        "Tutar",
        "Sonraki Bakiye",
        "El No",
        "Kare",
        "İşlemi Yapan",
        "Not",
      ];
      const lines = rows.map((r) => [
        r.id,
        formatDateTime(r.createdAt, true),
        r.username,
        r.fullName,
        TX_TYPES[r.type],
        r.amount,
        r.balanceAfter,
        r.roundId,
        r.cell,
        actorLabel(r.type, r.actor),
        r.note,
      ]);
      // BOM + semicolons so that Turkish Excel opens the file correctly.
      const csv = `\uFEFF${[header, ...lines].map((l) => l.map(csvCell).join(";")).join("\r\n")}`;
      return new Response(csv, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="wolttombala-islemler-${istanbulDay(new Date())}.csv"`,
          "Cache-Control": "no-store",
        },
      });
    }

    const { page, pageSize, offset } = pageParams(params);
    const [rows, totals] = await Promise.all([
      listTransactions(where, pageSize, offset),
      transactionTotals(where),
    ]);
    return { rows, page, pageSize, ...totals };
  });
}
