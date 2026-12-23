"use client";

import {
  Activity,
  ArrowRight,
  Banknote,
  Clock3,
  Coins,
  Dices,
  History,
  Scale,
  Trophy,
  UserPlus,
  Users,
  Wallet,
  WalletCards,
} from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { ChartCard } from "@/components/admin/Charts";
import { PageHeader, useApi } from "@/components/admin/common";
import { ErrorNote } from "@/components/ui";
import { useRealtime } from "@/components/useRealtime";
import { CELL_COUNT, LOG_CATEGORIES, PHASE_LABELS, type LogCategory } from "@/lib/constants";
import { formatDateTime, formatNumber, formatSigned } from "@/lib/format";
import type { DashboardData } from "@/lib/types";

const GOLD = "#d4af37";
const RED = "#d6322b";

function Kpi({
  label,
  value,
  sub,
  icon,
  tone = "text-gold",
  children,
}: {
  label: string;
  value: string | null;
  sub?: string;
  icon: ReactNode;
  tone?: string;
  children?: ReactNode;
}) {
  return (
    <div className="panel p-4">
      <div className="flex items-center justify-between text-gold/80">
        <span className="eyebrow">{label}</span>
        {icon}
      </div>
      {value === null ? (
        <div className="mt-2 h-8 w-24 animate-pulse rounded bg-line/50" />
      ) : (
        <div className={`mt-1 text-[28px] leading-tight font-black tabular-nums ${tone}`}>{value}</div>
      )}
      {sub && <div className="text-xs text-ink/60">{sub}</div>}
      {children}
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-line bg-black px-2.5 py-2">
      <div className="text-[10px] font-bold uppercase text-ink/50">{label}</div>
      <div className="text-base font-black text-gold tabular-nums">{value}</div>
    </div>
  );
}

const shortDay = (day: string) => `${day.slice(8)}.${day.slice(5, 7)}`;

export default function DashboardPage() {
  const { data, error, reload } = useApi<DashboardData>("/api/admin/dashboard", 4000);
  useRealtime("admin", "refresh", reload);
  useRealtime("game", "refresh", reload);
  const live = data?.live;
  const today = data && data.daily.length ? data.daily[data.daily.length - 1] : null;
  const participantFill = live ? Math.min(100, (live.participants / Math.max(1, live.minParticipants)) * 100) : 0;
  const liveCapacity = live?.capacity ?? CELL_COUNT;

  return (
    <>
      <PageHeader
        title="Genel Bakış"
        description="Canlı durum, kasa akışı, ödemeler ve son yönetici işlemleri. Birkaç saniyede bir güncellenir."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/admin/eller" className="btn btn-outline btn-sm">
              <Dices size={14} /> Eller ve Satışlar
            </Link>
            <Link href="/admin/bakiye" className="btn btn-outline btn-sm">
              <Wallet size={14} /> Bakiye İşlemleri
            </Link>
            <Link href="/admin/islemler" className="btn btn-outline btn-sm">
              <History size={14} /> İşlem Geçmişi
            </Link>
          </div>
        }
      />
      {error && (
        <div className="mb-3 overflow-hidden rounded-lg">
          <ErrorNote message={error} onRetry={reload} />
        </div>
      )}
      {data?.maintenance && (
        <div className="mb-3 rounded-lg border border-alert/70 bg-alert/15 px-3 py-2 text-sm font-semibold text-[#ffb3ae]" role="alert">
          Bakım modu açık: kare satın alınamaz ve yeni el başlatılmaz.
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Kpi
          label="Toplam Üye"
          icon={<Users size={18} />}
          value={data ? formatNumber(data.memberCount) : null}
          sub={data ? `Aktif: ${formatNumber(data.activeMembers)} üye` : undefined}
        />
        <Kpi
          label="Bugünkü Kayıtlar"
          icon={<UserPlus size={18} />}
          value={data ? `+${formatNumber(data.newToday)}` : null}
          sub="Bugün katılan yeni üye"
        />
        <Kpi
          label="Toplam Bakiye"
          icon={<Coins size={18} />}
          value={data ? formatNumber(data.totalBalance) : null}
          sub="Üyelerdeki eğlence kredisi"
        />
        <Kpi
          label="Toplam Ödeme"
          icon={<WalletCards size={18} />}
          value={data ? formatNumber(data.totalPayments) : null}
          sub="Onaylanan ödeme talepleri (kredi)"
        />
        <Kpi
          label="Bekleyen Ödeme Talebi"
          icon={<Wallet size={18} />}
          value={data ? `${formatNumber(data.pendingPaymentCount)} adet` : null}
          tone={data && data.pendingPaymentCount > 0 ? "text-alert" : "text-gold"}
          sub={data ? `${formatNumber(data.pendingPaymentAmount)} kredi onay bekliyor` : undefined}
        >
          {data && data.pendingPaymentCount > 0 && (
            <Link href="/admin/odemeler" className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-gold hover:underline">
              Ödemeleri incele <ArrowRight size={12} />
            </Link>
          )}
        </Kpi>
        <Kpi
          label="Bekleyen Çekim Talebi"
          icon={<Banknote size={18} />}
          value={data ? `${formatNumber(data.pendingWithdrawalCount)} adet` : null}
          tone={data && data.pendingWithdrawalCount > 0 ? "text-alert" : "text-gold"}
          sub={data ? `${formatNumber(data.pendingWithdrawalAmount)} kredi çekim bekliyor` : undefined}
        >
          {data && data.pendingWithdrawalCount > 0 && (
            <Link href="/admin/cekim-talepleri" className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-gold hover:underline">
              Çekim taleplerini incele <ArrowRight size={12} />
            </Link>
          )}
        </Kpi>
        <Kpi
          label="Toplam Kazanan"
          icon={<Trophy size={18} />}
          value={data ? formatNumber(data.totalWinners) : null}
          sub="Ödül kazanan el sayısı"
        />
        <Kpi
          label="Aktif Oyun"
          icon={<Activity size={18} />}
          value={data ? (live ? `${live.participants} / ${live.minParticipants} katılımcı` : data.running ? "Bekleniyor" : "Durduruldu") : null}
          sub={
            data
              ? live
                ? `El #${live.roundId} · ${PHASE_LABELS[live.phase]} · ${formatNumber(live.soldCount)} / ${formatNumber(liveCapacity)} kare · ${formatNumber(live.sales)} kredi`
                : data.running
                  ? "Aktif el yok; yenisi açılıyor"
                  : "Turlar yönetici tarafından durduruldu"
              : undefined
          }
        >
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line/50" title="Katılımcı ilerlemesi">
            <div className="h-full bg-gold transition-[width]" style={{ width: `${participantFill}%` }} />
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line/50" title="Tablo doluluk oranı">
            <div
              className="h-full bg-[#8a6e23] transition-[width]"
              style={{ width: `${Math.min(100, ((live?.soldCount ?? 0) / Math.max(1, liveCapacity)) * 100)}%` }}
            />
          </div>
        </Kpi>
        <Kpi
          label="Bugünün Oyunu"
          icon={<Dices size={18} />}
          value={today ? `${formatNumber(today.rounds)} el` : null}
          sub={today ? `${formatNumber(today.winners)} kazanan · ${formatNumber(today.participants)} katılım` : undefined}
        />
        <Kpi
          label="Kasa Farkı"
          icon={<Scale size={18} />}
          value={data ? formatSigned(data.difference) : null}
          tone={data && data.difference < 0 ? "text-alert" : "text-gold"}
          sub={data ? `${formatNumber(data.totalSales)} satış − ${formatNumber(data.totalPrizes)} ödül` : undefined}
        />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="grid gap-4 md:grid-cols-2">
          <ChartCard
            title="El Bazında Satış ve Ödül"
            subtitle="Satış yapılan son 30 el (kredi)"
            series={[
              { name: "Satış", color: GOLD },
              { name: "Ödül", color: RED },
            ]}
            data={data ? data.rounds.map((r) => ({ label: `#${r.id}`, title: `El #${r.id}`, values: [r.sales, r.payout] })) : null}
          />
          <ChartCard
            title="Günlük Kasa Farkı"
            subtitle="Son 14 gün: satış − ödül (kredi)"
            series={[{ name: "Kasa farkı", color: GOLD }]}
            negativeColor={RED}
            legend={
              <>
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-gold" /> Artı
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-alert" /> Eksi
                </span>
              </>
            }
            data={data ? data.daily.map((d) => ({ label: shortDay(d.day), title: shortDay(d.day), values: [d.difference] })) : null}
          />
          <ChartCard
            title="Günlük Satış ve Ödül"
            subtitle="Son 14 gün (kredi)"
            series={[
              { name: "Satış", color: GOLD },
              { name: "Ödül", color: RED },
            ]}
            data={data ? data.daily.map((d) => ({ label: shortDay(d.day), title: shortDay(d.day), values: [d.sales, d.prizes] })) : null}
          />
          <ChartCard
            title="Yeni Üyeler"
            subtitle="Son 14 gün"
            series={[{ name: "Üye", color: "#e9cf7a" }]}
            data={data ? data.daily.map((d) => ({ label: shortDay(d.day), title: shortDay(d.day), values: [d.newMembers] })) : null}
          />
        </div>

        <div className="space-y-4">
          <section className="panel p-4">
            <h2 className="text-sm font-extrabold text-gold">Bugünün Oyun İstatistikleri</h2>
            {today ? (
              <>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <MiniStat label="Oynanan el" value={formatNumber(today.rounds)} />
                  <MiniStat label="Kazanan" value={formatNumber(today.winners)} />
                  <MiniStat label="Katılımcı" value={formatNumber(today.participants)} />
                  <MiniStat label="Yeni üye" value={formatNumber(today.newMembers)} />
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
                  <div className="rounded-md border border-line bg-black px-2 py-1.5">
                    <div className="text-[10px] font-bold uppercase text-ink/50">Satış</div>
                    <div className="font-extrabold text-gold tabular-nums">{formatNumber(today.sales)}</div>
                  </div>
                  <div className="rounded-md border border-line bg-black px-2 py-1.5">
                    <div className="text-[10px] font-bold uppercase text-ink/50">Ödül</div>
                    <div className="font-extrabold text-[#ff928b] tabular-nums">{formatNumber(today.prizes)}</div>
                  </div>
                  <div className="rounded-md border border-line bg-black px-2 py-1.5">
                    <div className="text-[10px] font-bold uppercase text-ink/50">Fark</div>
                    <div className={`font-extrabold tabular-nums ${today.difference < 0 ? "text-alert" : "text-gold"}`}>
                      {formatSigned(today.difference)}
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <p className="mt-3 text-sm text-ink/55">Veri bekleniyor…</p>
            )}
          </section>

          <section className="panel p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-1.5 text-sm font-extrabold text-gold">
                <Clock3 size={15} aria-hidden /> Son Yönetici İşlemleri
              </h2>
              <Link href="/admin/loglar" className="text-xs font-bold text-gold hover:underline">
                Tüm loglar →
              </Link>
            </div>
            {!data ? (
              <div className="mt-3 space-y-2">
                {Array.from({ length: 5 }, (_, i) => (
                  <div key={i} className="h-4 animate-pulse rounded bg-line/50" />
                ))}
              </div>
            ) : data.recentLogs.length === 0 ? (
              <p className="mt-3 text-sm text-ink/55">Henüz log kaydı yok.</p>
            ) : (
              <ul className="mt-2 max-h-[420px] divide-y divide-line/50 overflow-y-auto text-sm">
                {data.recentLogs.map((log) => (
                  <li key={log.id} className="py-2">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-ink/55">
                      <span className="tabular-nums">{formatDateTime(log.createdAt, true)}</span>
                      <span className="rounded border border-line px-1 font-bold">
                        {LOG_CATEGORIES[log.category as LogCategory] ?? log.category}
                      </span>
                      {log.username && <span className="font-bold text-gold">{log.username}</span>}
                    </div>
                    <p className="mt-0.5 text-[13px] leading-snug text-ink/85">{log.description}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel p-4">
            <h2 className="text-sm font-extrabold text-gold">Hızlı Bağlantılar</h2>
            <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
              {[
                ["/admin/uyeler", "Üyeler"],
                ["/admin/odemeler", "Ödemeler"],
                ["/admin/cekim-talepleri", "Çekim Talepleri"],
                ["/admin/odeme-yontemleri", "Ödeme Yöntemleri"],
                ["/admin/kazananlar", "Kazananlar"],
                ["/admin/kasa", "Kasa Hesabı"],
                ["/admin/sistem-durumu", "Sistem Durumu"],
                ["/admin/destek", "Canlı Destek"],
              ].map(([href, label]) => (
                <Link key={href} href={href} className="rounded-md border border-line bg-black px-3 py-2 font-bold text-ink/80 hover:border-gold/60 hover:text-gold">
                  {label}
                </Link>
              ))}
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
