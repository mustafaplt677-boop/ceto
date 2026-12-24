"use client";

import { KeyRound, Snowflake, Wand2 } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { useToast } from "@/components/providers";
import { ConfirmDialog, Drawer, ErrorNote, Loading } from "@/components/ui";
import { api } from "@/lib/client";
import { formatBirthDate, formatDateTime, formatNumber, formatPhone } from "@/lib/format";
import type { MemberDetail } from "@/lib/types";
import { validatePassword } from "@/lib/validation";
import { BalanceForm } from "./BalanceForm";
import { MemberStatus, useApi } from "./common";
import { TransactionTable } from "./TransactionTable";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-line pt-4">
      <h3 className="eyebrow mb-3">{title}</h3>
      {children}
    </section>
  );
}

function randomPassword() {
  const alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from(crypto.getRandomValues(new Uint32Array(10)), (n) => alphabet[n % alphabet.length]).join("");
}

/** Right-hand detail panel: profile, credit loading, password reset and history. */
export function MemberDrawer({
  id,
  onClose,
  onChanged,
}: {
  id: number;
  onClose: () => void;
  onChanged: () => void;
}) {
  const toast = useToast();
  const [limit, setLimit] = useState(20);
  const { data, error, reload } = useApi<MemberDetail>(`/api/admin/members/${id}?limit=${limit}`);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState<"password" | "status" | null>(null);
  const [busy, setBusy] = useState(false);
  const member = data?.member;
  const suspending = member?.status === "active";

  function changed() {
    reload();
    onChanged();
  }

  async function run(body: object, success: string) {
    setBusy(true);
    try {
      await api(`/api/admin/members/${id}`, body);
      toast.success(success);
      setConfirm(null);
      changed();
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      setConfirm(null);
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer
      open
      onClose={onClose}
      // Usernames are case sensitive on screen, so they are not set in the all-caps display font.
      title={member ? <span className="font-sans">{member.username}</span> : "Üye Detayı"}
      subtitle={member?.fullName}
    >
      {error && <ErrorNote message={error} onRetry={reload} />}
      {!member ? (
        !error && <Loading />
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between rounded-lg border border-gold/60 bg-gold/10 px-4 py-3">
            <div>
              <div className="eyebrow">Bakiye</div>
              <div className="text-3xl font-black text-gold tabular-nums">
                {formatNumber(member.balance)} <span className="text-sm text-ink/60">kredi</span>
              </div>
            </div>
            <MemberStatus status={member.status} />
          </div>

          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            {[
              ["Ad", member.firstName || "—"],
              ["Soyad", member.lastName || "—"],
              ["E-posta", member.email || "—"],
              ["Telefon", formatPhone(member.phone)],
              ["TC Kimlik No", member.tcKimlikNo || "—"],
              ["Doğum tarihi", formatBirthDate(member.birthDate)],
              ["Kayıt tarihi", formatDateTime(member.createdAt)],
              ["Son giriş", formatDateTime(member.lastLoginAt)],
              ["Aldığı kare", formatNumber(member.tickets)],
              ["Harcanan", `${formatNumber(member.spent)} kredi`],
              ["Kazandığı ödül", `${formatNumber(member.won)} kredi`],
              ["Toplam yüklenen", `${formatNumber(member.loaded)} kredi`],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-[11px] font-bold uppercase text-ink/50">{label}</dt>
                <dd className="font-semibold break-words">{value}</dd>
              </div>
            ))}
          </dl>

          <Section title="Bakiye yükleme">
            <BalanceForm member={member} onDone={changed} />
          </Section>

          <Section title="Şifre sıfırlama">
            <div className="flex gap-2">
              <input
                className="field"
                aria-label="Yeni şifre"
                placeholder="Yeni şifre (en az 6 karakter)"
                autoComplete="off"
                maxLength={72}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button type="button" className="btn btn-outline" onClick={() => setPassword(randomPassword())}>
                <Wand2 size={14} /> Üret
              </button>
            </div>
            <button
              type="button"
              className="btn btn-outline mt-2 w-full"
              disabled={!password}
              onClick={() => {
                const problem = validatePassword(password);
                if (problem) toast.error(problem);
                else setConfirm("password");
              }}
            >
              <KeyRound size={14} /> Şifreyi Sıfırla
            </button>
          </Section>

          <Section title="Hesap durumu">
            <button type="button" className={`btn w-full ${suspending ? "btn-outline !text-[#ff928b]" : "btn-gold"}`} onClick={() => setConfirm("status")}>
              <Snowflake size={14} /> {suspending ? "Hesabı Dondur" : "Hesabı Aktifleştir"}
            </button>
          </Section>

          <Section title="Oyun Geçmişi">
            {data.gameHistory.length === 0 ? (
              <p className="text-sm text-ink/55">Bu üye henüz bir elde kare almadı.</p>
            ) : (
              <div className="max-h-64 overflow-auto rounded-md border border-line">
                <table className="tbl">
                  <thead>
                    <tr>
                      <th>El</th>
                      <th>Tarih</th>
                      <th className="num">Kare</th>
                      <th className="num">Harcanan</th>
                      <th>Sonuç</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.gameHistory.map((entry) => (
                      <tr key={entry.roundId}>
                        <td className="font-bold text-gold">#{entry.roundId}</td>
                        <td className="whitespace-nowrap text-xs">{formatDateTime(entry.startedAt)}</td>
                        <td className="num">{entry.cells}</td>
                        <td className="num">{formatNumber(entry.spent)}</td>
                        <td>
                          {entry.won ? (
                            <span className="font-extrabold text-gold">Kazandı +{formatNumber(entry.prize)}</span>
                          ) : (
                            <span className="text-ink/45">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>

          <Section title={`Kazandığı Ödüller (${formatNumber(data.rewards.length)})`}>
            {data.rewards.length === 0 ? (
              <p className="text-sm text-ink/55">Bu üye henüz ödül kazanmadı.</p>
            ) : (
              <ul className="divide-y divide-line/60 rounded-md border border-line text-sm">
                {data.rewards.map((reward) => (
                  <li key={reward.roundId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                    <span className="font-bold text-gold">El #{reward.roundId}</span>
                    <span className="text-xs text-ink/70">
                      Kare <span className="font-bold text-alert">{reward.cell}</span>
                    </span>
                    <span className="font-extrabold text-gold tabular-nums">+{formatNumber(reward.prize)} kredi</span>
                    <span className="text-xs text-ink/55">{formatDateTime(reward.drawnAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title={`Hareketler (${formatNumber(data.transactionCount)})`}>
            <div className="max-h-80 overflow-auto rounded-md border border-line">
              <TransactionTable rows={data.transactions} compact emptyText="Bu üyenin henüz hareketi yok." />
            </div>
            <div className="mt-2 flex justify-between gap-2">
              {data.transactions.length < data.transactionCount && limit < 500 ? (
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setLimit((l) => l + 50)}>
                  Daha fazla göster
                </button>
              ) : (
                <span />
              )}
              <Link href={`/admin/islemler?uye=${encodeURIComponent(member.username)}`} className="self-center text-xs font-bold text-gold hover:underline">
                İşlem geçmişinde aç →
              </Link>
            </div>
          </Section>

          <ConfirmDialog
            open={confirm === "password"}
            title="Şifre Sıfırlansın mı?"
            confirmLabel="Sıfırla"
            danger
            busy={busy}
            onCancel={() => setConfirm(null)}
            onConfirm={async () => {
              if (await run({ action: "password", password }, "Şifre sıfırlandı.")) setPassword("");
            }}
          >
            <p>
              <strong className="text-gold">{member.username}</strong> için yeni şifre aşağıdaki gibi olacak ve üyenin açık oturumları kapatılacak.
              Şifreyi üyeye iletmeyi unutmayın; sonradan görüntülenemez.
            </p>
            <p className="mt-3 rounded-md border border-line bg-black px-3 py-2 font-mono text-base break-all text-gold select-all">{password}</p>
          </ConfirmDialog>

          <ConfirmDialog
            open={confirm === "status"}
            title={suspending ? "Hesap Dondurulsun mu?" : "Hesap Aktifleştirilsin mi?"}
            confirmLabel={suspending ? "Dondur" : "Aktifleştir"}
            danger={suspending}
            busy={busy}
            onCancel={() => setConfirm(null)}
            onConfirm={() =>
              run(
                { action: "status", status: suspending ? "suspended" : "active" },
                suspending ? "Hesap donduruldu." : "Hesap aktifleştirildi.",
              )
            }
          >
            {suspending
              ? `${member.username} oturumdan çıkarılacak ve aktifleştirilene kadar giriş yapamayacak.`
              : `${member.username} yeniden giriş yapıp oynayabilecek.`}
          </ConfirmDialog>
        </div>
      )}
    </Drawer>
  );
}
