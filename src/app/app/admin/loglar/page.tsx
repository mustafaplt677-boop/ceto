"use client";

import { FileText, Search } from "lucide-react";
import { useState } from "react";
import { PageHeader, useApi, useDebounced } from "@/components/admin/common";
import { Badge, EmptyState, ErrorNote, Pagination, TableSkeleton } from "@/components/ui";
import { useRealtime } from "@/components/useRealtime";
import { LOG_CATEGORIES, type LogCategory } from "@/lib/constants";
import { formatDateTime } from "@/lib/format";
import type { LogRow, Paged } from "@/lib/types";

const ROLE_LABELS: Record<LogRow["actorRole"], string> = {
  admin: "Yönetici",
  member: "Üye",
  system: "Sistem",
  guest: "Misafir",
};

function roleTone(role: LogRow["actorRole"]) {
  return role === "admin" ? ("gold" as const) : ("muted" as const);
}

export default function LogsPage() {
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(30);
  const q = useDebounced(search.trim());

  const params = new URLSearchParams({ category, q, page: String(page), pageSize: String(pageSize) });
  const { data, error, loading, reload } = useApi<Paged<LogRow>>(`/api/admin/logs?${params}`, 8000);
  useRealtime("admin", "refresh", reload);

  const filtered = category !== "" || q !== "";

  return (
    <>
      <PageHeader
        title="Sistem Log Kayıtları"
        description="Yönetici ve üye işlemlerinin, bakiye değişikliklerinin, ödeme ve oyun olaylarının otomatik denetim kaydı."
      />

      <div className="panel overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <select
            className="field w-auto"
            aria-label="Log türü"
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Tüm işlem türleri</option>
            {(Object.keys(LOG_CATEGORIES) as LogCategory[]).map((key) => (
              <option key={key} value={key}>
                {LOG_CATEGORIES[key]}
              </option>
            ))}
          </select>
          <label className="relative min-w-52 flex-1">
            <Search size={15} className="absolute top-1/2 left-3 -translate-y-1/2 text-ink/50" aria-hidden />
            <input
              className="field !pl-9"
              aria-label="Loglarda ara"
              placeholder="Kullanıcı, açıklama veya işlem kodu ara…"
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
                setCategory("");
                setSearch("");
                setPage(1);
              }}
            >
              Temizle
            </button>
          )}
        </div>

        <div className="border-b border-line bg-black px-3 py-2 text-xs text-ink/60">
          Salt okunur denetim kaydı: loglar bu panelden veya API üzerinden silinemez ya da değiştirilemez; veritabanı tetikleyicileriyle korunur.
        </div>

        {error && <ErrorNote message={error} onRetry={reload} />}

        <div className="table-wrap">
          <table className={`tbl ${loading && data ? "opacity-50" : ""}`}>
            <thead>
              <tr>
                <th>Tarih / Saat</th>
                <th>Kullanıcı</th>
                <th>İşlem Türü</th>
                <th>Açıklama</th>
              </tr>
            </thead>
            <tbody>
              {!data ? (
                <TableSkeleton cols={4} />
              ) : (
                data.rows.map((log) => (
                  <tr key={log.id}>
                    <td className="whitespace-nowrap text-ink/75 tabular-nums">{formatDateTime(log.createdAt, true)}</td>
                    <td>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-extrabold text-gold">{log.username ?? "—"}</span>
                        <Badge tone={roleTone(log.actorRole)}>{ROLE_LABELS[log.actorRole] ?? log.actorRole}</Badge>
                      </div>
                    </td>
                    <td>
                      <div className="font-semibold">
                        {LOG_CATEGORIES[log.category as LogCategory] ?? log.category}
                      </div>
                      <div className="font-mono text-[10px] text-ink/45">{log.action}</div>
                    </td>
                    <td className="max-w-xl text-ink/85">{log.description}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          {data && data.rows.length === 0 && (
            <EmptyState
              icon={<FileText size={22} />}
              title={filtered ? "Eşleşen log kaydı yok" : "Henüz log kaydı yok"}
              text={filtered ? "Filtre veya arama ifadesini değiştirin." : "Sistemde gerçekleşen işlemler burada otomatik olarak listelenecek."}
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
