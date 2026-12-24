"use client";

import { ArrowLeft, Banknote, Coins, Grid3x3, Headset, KeyRound, LayoutDashboard, RefreshCw, Save, Trophy, UserRound, Wallet } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useSession, useToast } from "@/components/providers";
import { useRealtime } from "@/components/useRealtime";
import { Badge, ErrorNote, Loading, Spinner } from "@/components/ui";
import { UserAvatar } from "@/components/UserAvatar";
import { AVATAR_OPTIONS, displayName, normalizeAvatar, type UserAvatar as AvatarKind } from "@/lib/avatars";
import { api } from "@/lib/client";
import { PAYMENT_STATUS_LABELS, type PaymentStatus } from "@/lib/constants";
import { formatBirthDate, formatDateTime, formatNumber, formatPhone } from "@/lib/format";
import type { PlayerPanelData } from "@/lib/types";
import { validateNickname } from "@/lib/validation";
import { TransactionTable } from "./admin/TransactionTable";
import { PasswordModal } from "./AuthModals";
import { PaymentModal } from "./PaymentModal";
import { SupportModal } from "./SupportModal";
import { WithdrawModal } from "./WithdrawModal";

function paymentTone(status: PaymentStatus) {
  if (status === "approved") return "gold" as const;
  if (status === "rejected") return "alert" as const;
  return "muted" as const;
}

function StatCard({ icon, label, value, sub }: { icon: ReactNode; label: string; value: string; sub?: string }) {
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

/** Member dashboard: profile, balance, totals, ledger, payment requests, rewards and game history. */
export function PlayerPanel() {
  const { me, setMe, getVersion, syncMe } = useSession();
  const toast = useToast();
  const [data, setData] = useState<PlayerPanelData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [nickname, setNickname] = useState("");
  const [avatar, setAvatar] = useState<AvatarKind>("bay");
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const hasData = useRef(false);
  const profileDirty = useRef(false);

  const viewerId = me?.id ?? null;
  const viewerRole = me?.role ?? null;

  const load = useCallback(
    async (silent: boolean) => {
      if (inFlight.current) return;
      inFlight.current = true;
      const version = getVersion();
      if (!silent) setLoading(true);
      try {
        const result = await api<PlayerPanelData>("/api/me/panel");
        hasData.current = true;
        setData(result);
        if (!profileDirty.current) {
          setNickname(result.profile.nickname ?? "");
          setAvatar(normalizeAvatar(result.profile.avatar));
        }
        setError(null);
        syncMe(
          {
            id: result.profile.id,
            username: result.profile.username,
            fullName: result.profile.fullName,
            nickname: result.profile.nickname,
            avatar: normalizeAvatar(result.profile.avatar),
            role: result.profile.role,
            balance: result.profile.balance,
          },
          version,
        );
      } catch (err) {
        if (!hasData.current) setError((err as Error).message);
      } finally {
        inFlight.current = false;
        setLoading(false);
      }
    },
    [getVersion, syncMe],
  );

  useEffect(() => {
    if (viewerId === null) {
      hasData.current = false;
      profileDirty.current = false;
      setData(null);
      setError(null);
      setLoading(false);
      return;
    }
    profileDirty.current = false;
    void load(false);
    const timer = window.setInterval(() => {
      if (!document.hidden) void load(true);
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [viewerId, viewerRole, load]);

  const refresh = useCallback(() => {
    void load(true);
  }, [load]);
  useRealtime("game", "refresh", refresh);
  useRealtime("admin", "refresh", refresh);

  function resetProfileForm() {
    profileDirty.current = false;
    if (data) {
      setNickname(data.profile.nickname ?? "");
      setAvatar(normalizeAvatar(data.profile.avatar));
    }
    setProfileError(null);
  }

  async function saveProfile() {
    if (savingProfile) return;
    const clean = nickname.trim().replace(/\s+/g, " ");
    const problem = validateNickname(clean);
    if (problem) {
      setProfileError(problem);
      return;
    }
    setSavingProfile(true);
    setProfileError(null);
    try {
      const saved = await api<{ ok: boolean; nickname: string | null; avatar: AvatarKind }>("/api/me/panel", {
        nickname: clean,
        avatar,
      });
      const savedNickname = saved.nickname ?? null;
      const savedAvatar = normalizeAvatar(saved.avatar);
      profileDirty.current = false;
      setNickname(savedNickname ?? "");
      setAvatar(savedAvatar);
      setData((current) =>
        current
          ? { ...current, profile: { ...current.profile, nickname: savedNickname, avatar: savedAvatar } }
          : current,
      );
      if (me) setMe({ ...me, nickname: savedNickname, avatar: savedAvatar });
      toast.success("Rumuz ve avatar güncellendi.");
    } catch (err) {
      setProfileError((err as Error).message || "Profil kaydedilemedi.");
    } finally {
      setSavingProfile(false);
    }
  }

  if (viewerId === null) {
    return (
      <main className="grid min-h-[60vh] place-items-center px-4 py-10">
        <section className="panel max-w-md p-8 text-center">
          <UserRound className="mx-auto text-gold" size={34} aria-hidden />
          <h1 className="mt-3 font-display text-2xl font-bold text-gold">Oyuncu Paneli</h1>
          <p className="mt-2 text-sm text-ink/70">
            Hesabınızı, bakiyenizi ve oyun geçmişinizi görmek için giriş yapın. Giriş formu sayfanın sağ üstündedir.
          </p>
          <Link href="/" className="btn btn-outline mt-5">
            Oyun ekranına dön
          </Link>
        </section>
      </main>
    );
  }

  if (!data && error) {
    return (
      <main className="mx-auto max-w-[1100px] px-3 py-6 md:px-5">
        <section className="panel overflow-hidden">
          <ErrorNote message={error} onRetry={() => void load(false)} />
        </section>
      </main>
    );
  }

  if (!data) {
    return (
      <main className="mx-auto max-w-[1100px] px-3 py-6 md:px-5">
        <section className="panel">
          <Loading label="Oyuncu paneli yükleniyor…" />
        </section>
      </main>
    );
  }

  const { profile, stats, activeRound } = data;
  const myCells = activeRound?.myCells ?? [];

  return (
    <main className="mx-auto max-w-[1200px] space-y-4 px-3 py-5 md:px-5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2 font-display text-2xl font-bold text-gold">
            <LayoutDashboard size={22} aria-hidden /> Oyuncu Paneli
          </h1>
          <p className="text-sm text-ink/60">Hesabınız, kareleriniz, ödemeleriniz ve kredi hareketleriniz</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/" className="btn btn-outline btn-sm">
            <ArrowLeft size={14} aria-hidden /> Ana Sayfaya Dön
          </Link>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => void load(false)} disabled={loading}>
            <RefreshCw size={14} className={loading ? "animate-spin" : undefined} /> Yenile
          </button>
        </div>
      </div>

      <section className="panel p-4 sm:p-5" aria-label="Profil bilgileri">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <UserAvatar avatar={profile.avatar} size={56} className="border-2" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate font-display text-xl font-bold text-gold">
                  {displayName(profile.nickname, profile.username)}
                </h2>
                <Badge tone={profile.status === "active" ? "gold" : "alert"}>
                  {profile.status === "active" ? "Aktif Üye" : "Askıya Alındı"}
                </Badge>
                {profile.role === "admin" && <Badge tone="muted">Yönetici</Badge>}
              </div>
              <p className="truncate text-sm text-ink/75">
                <span className="font-semibold text-gold/90">@{profile.username}</span> · {profile.fullName} ·{" "}
                {formatPhone(profile.phone)}
              </p>
              <p className="mt-1 text-xs text-ink/55">
                Kayıt: {formatDateTime(profile.createdAt)} · Son giriş: {formatDateTime(profile.lastLoginAt)}
              </p>
            </div>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="rounded-lg border border-gold/40 bg-gold/10 px-4 py-2 text-center">
              <div className="eyebrow">Kredi Bakiyesi</div>
              <div className="flex items-center justify-center gap-1.5 text-2xl font-black text-gold tabular-nums">
                <Coins size={20} aria-hidden /> {formatNumber(profile.balance)}
              </div>
            </div>
            {profile.role === "member" && (
              <div className="grid grid-cols-2 gap-1.5">
                <button type="button" className="btn btn-gold btn-sm" onClick={() => setPaymentOpen(true)}>
                  <Wallet size={14} /> Kredi Yükle
                </button>
                <button type="button" className="btn btn-gold btn-sm" onClick={() => setWithdrawOpen(true)}>
                  <Banknote size={14} /> Para Çek
                </button>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setSupportOpen(true)}>
                  <Headset size={14} /> Destek
                </button>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setPasswordOpen(true)}>
                  <KeyRound size={14} /> Şifre
                </button>
              </div>
            )}
          </div>
        </div>
        <dl className="mt-4 grid gap-2 border-t border-line pt-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {[
            ["Ad", profile.firstName || "—"],
            ["Soyad", profile.lastName || "—"],
            ["E-posta", profile.email || "—"],
            ["Telefon", formatPhone(profile.phone)],
            ["TC Kimlik No", profile.tcKimlikNo || "—"],
            ["Doğum tarihi", formatBirthDate(profile.birthDate)],
          ].map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-[10px] font-bold uppercase text-ink/50">{label}</dt>
              <dd className="font-semibold break-words text-ink/85">{value}</dd>
            </div>
          ))}
        </dl>
        {profile.role === "member" && (
          <div className="mt-4 border-t border-line pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-bold text-gold">Rumuz ve Avatar</h3>
                <p className="text-xs text-ink/55">
                  Sohbette ve oyunda görünen adınızı ve avatar karakterinizi seçin.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-gold/30 bg-gold/10 px-2 py-0.5 text-[10px] font-bold text-gold">
                <UserAvatar avatar={avatar} size={16} />
                Önizleme: {nickname.trim() ? nickname.trim() : profile.username}
              </span>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
              <label className="block">
                <span className="field-label">Rumuz</span>
                <input
                  className="field"
                  value={nickname}
                  onChange={(event) => {
                    setNickname(event.target.value);
                    profileDirty.current = true;
                    setProfileError(null);
                  }}
                  maxLength={24}
                  placeholder={profile.username}
                  disabled={savingProfile}
                />
                <span className="mt-1 block text-[10px] text-ink/45">
                  Boş bırakırsanız kullanıcı adınız görünür. 2-24 karakter.
                </span>
              </label>
              <div>
                <span className="field-label">Avatar karakteri</span>
                <div className="flex gap-2" role="radiogroup" aria-label="Avatar seçimi">
                  {AVATAR_OPTIONS.map((option) => {
                    const active = avatar === option.key;
                    return (
                      <button
                        key={option.key}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => {
                          setAvatar(option.key);
                          profileDirty.current = true;
                          setProfileError(null);
                        }}
                        disabled={savingProfile}
                        className={`flex items-center gap-2 rounded-md border px-2.5 py-2 text-left transition disabled:opacity-60 ${
                          active ? "border-gold bg-gold/15" : "border-line bg-black hover:border-gold/50"
                        }`}
                      >
                        <UserAvatar
                          avatar={option.key}
                          size={34}
                          className={active ? "ring-2 ring-gold/60" : ""}
                        />
                        <span className={`text-xs font-extrabold ${active ? "text-gold" : "text-ink/80"}`}>
                          {option.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
            {profileError && (
              <p
                role="alert"
                className="mt-2 rounded-md border border-alert/60 bg-alert/10 px-3 py-2 text-xs text-[#ffb3ae]"
              >
                {profileError}
              </p>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="btn btn-gold btn-sm"
                onClick={() => void saveProfile()}
                disabled={savingProfile}
              >
                {savingProfile ? <Spinner size={14} /> : <Save size={14} aria-hidden />} Kaydet
              </button>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={resetProfileForm}
                disabled={savingProfile}
              >
                Sıfırla
              </button>
              <span className="text-[10px] text-ink/45">Rumuz ve avatar kaydedildiğinde sohbette görünür.</span>
            </div>
          </div>
        )}
        {profile.role === "member" && profile.status === "suspended" && (
          <p role="alert" className="mt-3 rounded-md border border-alert/70 bg-alert/15 px-3 py-2 text-sm font-semibold text-[#ffb3ae]">
            Hesabınız askıya alındı. Oyuna katılmak ve yeni talep oluşturmak için canlı destekten yardım isteyebilirsiniz.
          </p>
        )}
      </section>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          icon={<Wallet size={13} aria-hidden />}
          label="Toplam Yüklenen"
          value={formatNumber(stats.totalLoaded)}
          sub="Onaylanan yüklemeler"
        />
        <StatCard
          icon={<Grid3x3 size={13} aria-hidden />}
          label="Oyunlarda Harcanan"
          value={formatNumber(stats.totalSpent)}
          sub={`${formatNumber(stats.roundsPlayed)} elde oynadınız`}
        />
        <StatCard
          icon={<Trophy size={13} aria-hidden />}
          label="Kazanılan Ödül"
          value={formatNumber(stats.totalWon)}
          sub={`${formatNumber(stats.wins)} kez kazandınız`}
        />
        <StatCard
          icon={<Coins size={13} aria-hidden />}
          label="İade Edilen Kredi"
          value={formatNumber(stats.totalRefunded)}
          sub="İptal edilen ellerden"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-4">
          <section className="panel p-4" aria-label="Bu eldeki karelerim">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 font-display text-lg font-bold text-gold">
                <Grid3x3 size={17} aria-hidden /> Bu Eldeki Karelerim
              </h2>
              {activeRound && (
                <span className="text-xs font-semibold text-ink/60">
                  El #{activeRound.id} · Kare {formatNumber(activeRound.price)} kredi · Ödül {formatNumber(activeRound.prize)} kredi
                </span>
              )}
            </div>
            {profile.role === "admin" ? (
              <p className="mt-3 text-sm text-ink/60">Yönetici hesapları oyuna katılamaz.</p>
            ) : !activeRound ? (
              <p className="mt-3 text-sm text-ink/60">Şu anda açık bir el yok. Yeni el açıldığında kareleriniz burada görünür.</p>
            ) : (
              <>
                <p className="mt-2 text-sm text-ink/70">
                  Katılımcı:{" "}
                  <strong className="text-gold tabular-nums">
                    {activeRound.participants} / {activeRound.minParticipants}
                  </strong>
                  {" · "}
                  {activeRound.status === "open"
                    ? activeRound.purchaseOpen
                      ? "Satın alma açık"
                      : "Katılım aşaması · satın alma henüz açılmadı"
                    : activeRound.status === "drawn"
                      ? "Çekiliş yapıldı"
                      : "El iptal edildi"}
                </p>
                {myCells.length ? (
                  <div className="mt-3 flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
                    {myCells.map((cell) => (
                      <span key={cell} className="rounded bg-gold px-2 py-0.5 text-xs font-extrabold text-black tabular-nums">
                        {cell}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="mt-3 rounded-md border border-line bg-black px-3 py-2.5 text-sm text-ink/65">
                    El #{activeRound.id} için henüz kareniz yok.{" "}
                    <Link href="/" className="font-bold text-gold hover:underline">
                      {activeRound.status === "open" && !activeRound.purchaseOpen
                        ? activeRound.joined
                          ? "Katıldınız; satın almanın açılmasını bekleyebilirsiniz."
                          : "Oyuna dönüp 'Oyuna Katıl' butonuna basabilirsiniz."
                        : "Oyuna dönüp kare seçebilirsiniz."}
                    </Link>
                  </p>
                )}
              </>
            )}
          </section>

          <section className="panel overflow-hidden" aria-label="Son kredi hareketleri">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
              <h2 className="font-display text-lg font-bold text-gold">Son Kredi Hareketleri</h2>
              <span className="text-xs text-ink/55">
                Son {data.transactions.length} / toplam {formatNumber(data.transactionCount)} kayıt
              </span>
            </div>
            <div className="overflow-x-auto">
              <TransactionTable rows={data.transactions} compact emptyText="Henüz kredi hareketiniz yok." />
            </div>
          </section>
        </div>

        <aside className="min-w-0 space-y-4">
          <section className="panel p-4" aria-label="Ödeme bildirimlerim">
            <h2 className="flex items-center gap-2 font-display text-lg font-bold text-gold">
              <Wallet size={17} aria-hidden /> Ödeme Bildirimlerim
            </h2>
            {data.payments.length === 0 ? (
              <p className="mt-2 text-sm text-ink/55">Henüz ödeme bildiriminiz yok.</p>
            ) : (
              <ul className="mt-2 divide-y divide-line/50">
                {data.payments.map((payment) => (
                  <li key={payment.id} className="py-2.5 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-bold text-ink">{payment.methodName}</span>
                      <Badge tone={paymentTone(payment.status)}>{PAYMENT_STATUS_LABELS[payment.status]}</Badge>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between gap-2 text-xs text-ink/60">
                      <span className="tabular-nums">
                        {formatNumber(payment.amount)} kredi · #{payment.id}
                      </span>
                      <span className="tabular-nums">{formatDateTime(payment.createdAt)}</span>
                    </div>
                    <div className="mt-0.5 truncate text-xs text-ink/50">Referans: {payment.reference}</div>
                    {payment.adminNote && (
                      <div className="mt-1 rounded border border-line bg-black px-2 py-1 text-xs text-ink/70">
                        Yönetici notu: {payment.adminNote}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel p-4" aria-label="Çekim taleplerim">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 font-display text-lg font-bold text-gold">
                <Banknote size={17} aria-hidden /> Çekim Taleplerim
              </h2>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setWithdrawOpen(true)}>
                Yeni Talep
              </button>
            </div>
            {(data.withdrawals ?? []).length === 0 ? (
              <p className="mt-2 text-sm text-ink/55">Henüz çekim talebiniz yok.</p>
            ) : (
              <ul className="mt-2 divide-y divide-line/50">
                {(data.withdrawals ?? []).map((withdrawal) => (
                  <li key={withdrawal.id} className="py-2.5 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-bold text-ink">
                        {formatNumber(withdrawal.amount)} kredi · #{withdrawal.id}
                      </span>
                      <Badge tone={paymentTone(withdrawal.status)}>{PAYMENT_STATUS_LABELS[withdrawal.status]}</Badge>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between gap-2 text-xs text-ink/60">
                      <span className="truncate">
                        IBAN: {withdrawal.iban.length > 8 ? `${withdrawal.iban.slice(0, 4)} •••• ${withdrawal.iban.slice(-4)}` : withdrawal.iban}
                      </span>
                      <span className="shrink-0 tabular-nums">{formatDateTime(withdrawal.createdAt)}</span>
                    </div>
                    <div className="mt-0.5 truncate text-xs text-ink/50">Hesap sahibi: {withdrawal.accountHolder}</div>
                    {withdrawal.adminNote && (
                      <div className="mt-1 rounded border border-line bg-black px-2 py-1 text-xs text-ink/70">
                        Yönetici notu: {withdrawal.adminNote}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel p-4" aria-label="Kazanılan ödüller">
            <h2 className="flex items-center gap-2 font-display text-lg font-bold text-gold">
              <Trophy size={17} aria-hidden /> Kazanılan Ödüller
            </h2>
            {data.rewards.length === 0 ? (
              <p className="mt-2 text-sm text-ink/55">Henüz ödül kazanmadınız.</p>
            ) : (
              <ul className="mt-2 divide-y divide-line/50 text-sm">
                {data.rewards.map((reward) => (
                  <li key={reward.roundId} className="flex items-center justify-between gap-2 py-2">
                    <div className="min-w-0">
                      <div className="font-bold text-gold">
                        El #{reward.roundId} · Kare {reward.cell}
                      </div>
                      <div className="text-xs text-ink/55">{formatDateTime(reward.drawnAt)}</div>
                    </div>
                    <span className="shrink-0 font-extrabold text-gold tabular-nums">+{formatNumber(reward.prize)} kredi</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel p-4" aria-label="Oyun geçmişim">
            <h2 className="flex items-center gap-2 font-display text-lg font-bold text-gold">
              <UserRound size={17} aria-hidden /> Oyun Geçmişim
            </h2>
            {data.gameHistory.length === 0 ? (
              <p className="mt-2 text-sm text-ink/55">Henüz katıldığınız bir el yok.</p>
            ) : (
              <ul className="mt-2 divide-y divide-line/50 text-sm">
                {data.gameHistory.slice(0, 10).map((entry) => (
                  <li key={entry.roundId} className="flex items-center justify-between gap-2 py-2">
                    <div className="min-w-0">
                      <div className="font-bold text-ink">
                        El #{entry.roundId} <span className="font-semibold text-ink/60">· {entry.cells} kare</span>
                      </div>
                      <div className="text-xs text-ink/55">
                        {formatDateTime(entry.startedAt)} · {formatNumber(entry.spent)} kredi
                      </div>
                    </div>
                    {entry.won ? (
                      <span className="shrink-0 rounded border border-alert/70 bg-alert/15 px-1.5 py-px text-[11px] font-bold text-[#ff928b]">
                        Kazandınız +{formatNumber(entry.prize)}
                      </span>
                    ) : (
                      <span className="shrink-0 text-xs text-ink/45">—</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>

      <PasswordModal open={passwordOpen} onClose={() => setPasswordOpen(false)} />
      {profile.role === "member" && (
        <>
          <PaymentModal
            open={paymentOpen}
            onClose={() => {
              setPaymentOpen(false);
              refresh();
            }}
          />
          <WithdrawModal
            open={withdrawOpen}
            onClose={() => {
              setWithdrawOpen(false);
              refresh();
            }}
          />
          <SupportModal
            open={supportOpen}
            onClose={() => {
              setSupportOpen(false);
              refresh();
            }}
          />
        </>
      )}
    </main>
  );
}
