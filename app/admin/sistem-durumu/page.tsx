"use client";

import { Activity, CheckCircle2, RefreshCw, TriangleAlert, XCircle } from "lucide-react";
import type { ReactNode } from "react";
import { PageHeader, useApi } from "@/components/admin/common";
import { Badge, ErrorNote, Loading } from "@/components/ui";
import { useRealtime } from "@/components/useRealtime";
import { PHASE_LABELS } from "@/lib/constants";
import { formatDateTime, formatNumber } from "@/lib/format";
import type { SystemStatus } from "@/lib/types";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-line/50 py-1.5 text-sm last:border-b-0">
      <span className="text-ink/55">{label}</span>
      <span className="text-right font-semibold break-all">{children}</span>
    </div>
  );
}

function Flag({ ok, label }: { ok: boolean; label: string }) {
  return ok ? (
    <span className="inline-flex items-center gap-1 text-gold">
      <CheckCircle2 size={14} aria-hidden /> {label}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-[#ff928b]">
      <XCircle size={14} aria-hidden /> {label}
    </span>
  );
}

function formatUptime(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  const d = Math.floor(s / 86_400);
  const h = Math.floor((s % 86_400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d} g ${h} sa`;
  if (h > 0) return `${h} sa ${m} dk`;
  if (m > 0) return `${m} dk ${s % 60} sn`;
  return `${s} sn`;
}

export default function SystemStatusPage() {
  const { data, error, reload } = useApi<SystemStatus>("/api/admin/system", 5000);
  useRealtime("admin", "refresh", reload);

  const tickerAge = data && data.game.tickerLastTickAt ? Math.max(0, Math.round((Date.parse(data.now) - data.game.tickerLastTickAt) / 1000)) : null;

  return (
    <>
      <PageHeader
        title="Sistem Durumu"
        description="Veritabanı, Supabase bağlantıları, API, oyun zamanlayıcısı ve sunucu ortamının canlı sağlık kontrolü."
        actions={
          <button type="button" className="btn btn-outline btn-sm" onClick={reload}>
            <RefreshCw size={14} /> Yenile
          </button>
        }
      />

      {error && (
        <div className="mb-3 overflow-hidden rounded-lg">
          <ErrorNote message={error} onRetry={reload} />
        </div>
      )}
      {!data ? (
        !error && <Loading label="Sistem durumu kontrol ediliyor…" />
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-ink/60">
            <span className="inline-flex items-center gap-1.5 font-bold">
              <Activity size={14} aria-hidden /> Son kontrol: {formatDateTime(data.lastCheckAt, true)}
            </span>
            <span>Otomatik yenileme 5 saniyede bir</span>
          </div>

          {data.warnings.length > 0 && (
            <div className="mb-4 rounded-lg border border-alert/60 bg-alert/10 p-3" role="alert">
              <div className="flex items-center gap-2 text-sm font-extrabold text-[#ffb3ae]">
                <TriangleAlert size={16} aria-hidden /> Uyarılar ({data.warnings.length})
              </div>
              <ul className="mt-2 list-inside list-disc space-y-1 text-sm text-ink/85">
                {data.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="panel p-4">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-sm font-extrabold text-gold">Veritabanı (Supabase PostgreSQL)</h2>
                <Badge tone={data.database.ok ? "gold" : "alert"}>{data.database.ok ? "Bağlı" : "Hata"}</Badge>
              </div>
              <Row label="Sorgu gecikmesi">{formatNumber(data.database.latencyMs)} ms</Row>
              <Row label="Sunucu zamanı">{data.database.serverTime ? formatDateTime(data.database.serverTime, true) : "—"}</Row>
              {data.database.error && (
                <p className="mt-2 rounded-md border border-alert/50 bg-alert/10 px-2.5 py-2 font-mono text-xs text-[#ffb3ae]">{data.database.error}</p>
              )}
            </section>

            <section className="panel p-4">
              <h2 className="mb-2 text-sm font-extrabold text-gold">Supabase ve Realtime Yapılandırması</h2>
              <Row label="NEXT_PUBLIC_SUPABASE_URL">
                <Flag ok={data.supabase.urlConfigured} label={data.supabase.urlConfigured ? "Tanımlı" : "Eksik"} />
              </Row>
              <Row label="NEXT_PUBLIC_SUPABASE_ANON_KEY">
                <Flag ok={data.supabase.anonKeyConfigured} label={data.supabase.anonKeyConfigured ? "Tanımlı" : "Eksik"} />
              </Row>
              <Row label="SUPABASE_SERVICE_ROLE_KEY (yalnızca sunucu)">
                <Flag ok={data.supabase.serviceKeyConfigured} label={data.supabase.serviceKeyConfigured ? "Tanımlı" : "Eksik"} />
              </Row>
              <Row label="Realtime yayını">
                <Flag
                  ok={data.supabase.realtimeConfigured}
                  label={data.supabase.realtimeConfigured ? "Etkin" : "Kapalı (yenileme yoklaması kullanılıyor)"}
                />
              </Row>
            </section>

            <section className="panel p-4">
              <h2 className="mb-2 text-sm font-extrabold text-gold">API ve Sunucu Ortamı</h2>
              <Row label="API durumu">
                <Flag ok label="Çalışıyor (bu yanıt sunucudan geldi)" />
              </Row>
              <Row label="Ortam">
                {data.runtime.environment}
                {data.runtime.vercelEnv ? ` · Vercel: ${data.runtime.vercelEnv}` : ""}
              </Row>
              <Row label="Node.js">{data.runtime.node}</Row>
              <Row label="Bölge">{data.runtime.region ?? "—"}</Row>
              <Row label="Dağıtım adresi">
                {data.runtime.deploymentUrl ? (
                  <a href={data.runtime.deploymentUrl} target="_blank" rel="noreferrer" className="text-gold break-all hover:underline">
                    {data.runtime.deploymentUrl}
                  </a>
                ) : (
                  "—"
                )}
              </Row>
              <Row label="Commit">{data.runtime.commit ? <span className="font-mono text-xs">{data.runtime.commit}</span> : "—"}</Row>
              <Row label="Çalışma süresi">{formatUptime(data.runtime.uptimeSeconds)}</Row>
            </section>

            <section className="panel p-4">
              <h2 className="mb-2 text-sm font-extrabold text-gold">Oyun Durumu</h2>
              <Row label="Turlar">
                <Flag ok={data.game.running} label={data.game.running ? "Açık (turlar dönüyor)" : "Durduruldu"} />
              </Row>
              <Row label="Bakım modu">
                <Flag ok={!data.game.maintenanceMode} label={data.game.maintenanceMode ? "Açık" : "Kapalı"} />
              </Row>
              <Row label="Sunucu zamanlayıcısı">
                {tickerAge === null ? (
                  <Flag ok={false} label="Henüz çalışmadı" />
                ) : (
                  <Flag ok={tickerAge <= 15 && !data.game.tickerLastError} label={`${tickerAge} sn önce çalıştı`} />
                )}
              </Row>
              {data.game.tickerLastError && (
                <p className="mt-2 rounded-md border border-alert/50 bg-alert/10 px-2.5 py-2 font-mono text-xs text-[#ffb3ae]">
                  Son hata: {data.game.tickerLastError}
                </p>
              )}
              <Row label="Aktif el">
                {data.game.activeRound ? (
                  <span>
                    #{data.game.activeRound.id} · {PHASE_LABELS[data.game.activeRound.phase]}
                  </span>
                ) : (
                  "Aktif el yok"
                )}
              </Row>
              {data.game.activeRound && (
                <>
                  <Row label="Katılımcı">
                    {data.game.activeRound.participants} / {data.game.activeRound.minParticipants}
                  </Row>
                  <Row label="Satılan kare">{formatNumber(data.game.activeRound.soldCount)}</Row>
                  <Row label="Bitiş zamanı">{formatDateTime(new Date(data.game.activeRound.endsAt).toISOString(), true)}</Row>
                </>
              )}
              <Row label="Açık el sayısı">{formatNumber(data.game.openRounds)}</Row>
              <Row label="Toplam el">{formatNumber(data.game.totalRounds)}</Row>
              <Row label="Son kazanan">
                {data.game.lastWinner ? (
                  <span>
                    El #{data.game.lastWinner.roundId} · {data.game.lastWinner.username} · Kare {data.game.lastWinner.cell} ·{" "}
                    {formatNumber(data.game.lastWinner.prize)} kredi
                  </span>
                ) : (
                  "—"
                )}
              </Row>
              <Row label="Son kazanan zamanı">
                {data.game.lastWinner ? formatDateTime(data.game.lastWinner.drawnAt, true) : "—"}
              </Row>
            </section>
          </div>

          <section className="panel mt-4 p-4">
            <h2 className="mb-2 text-sm font-extrabold text-gold">Sağlık Kontrolleri</h2>
            <ul className="divide-y divide-line/50">
              {data.checks.map((check) => (
                <li key={check.name} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span className="inline-flex items-center gap-2 font-bold">
                    {check.ok ? (
                      <CheckCircle2 size={16} className="text-gold" aria-hidden />
                    ) : (
                      <XCircle size={16} className="text-alert" aria-hidden />
                    )}
                    {check.name}
                  </span>
                  <span className={`text-xs ${check.ok ? "text-ink/65" : "text-[#ff928b]"}`}>{check.detail}</span>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </>
  );
}
