"use client";

import {
  Activity,
  ArrowLeft,
  Banknote,
  Coins,
  CreditCard,
  FileText,
  Headset,
  LayoutDashboard,
  Settings,
  Trophy,
  Users,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { useRealtime } from "@/components/useRealtime";
import { useApi } from "./common";

const ITEMS = [
  { href: "/admin", label: "Genel Bakış", icon: LayoutDashboard },
  { href: "/admin/uyeler", label: "Üyeler", icon: Users },
  { href: "/admin/odemeler", label: "Ödemeler", icon: Wallet },
  { href: "/admin/cekim-talepleri", label: "Çekim Talepleri", icon: Banknote },
  { href: "/admin/odeme-yontemleri", label: "Ödeme Yöntemleri", icon: CreditCard },
  { href: "/admin/kazananlar", label: "Kazananlar", icon: Trophy },
  { href: "/admin/kasa", label: "Kasa Hesabı", icon: Coins },
  { href: "/admin/sistem-durumu", label: "Sistem Durumu", icon: Activity },
  { href: "/admin/loglar", label: "Sistem Log Kayıtları", icon: FileText },
  { href: "/admin/ayarlar", label: "Ayarlar", icon: Settings },
  { href: "/admin/destek", label: "Canlı Destek", icon: Headset },
] as const;

export function AdminNav() {
  const pathname = usePathname();
  const listRef = useRef<HTMLUListElement>(null);
  const { data: support, reload: reloadSupport } = useApi<{ unread: number }>("/api/admin/support?summary=1", 20_000);
  useRealtime("admin", "refresh", reloadSupport);
  const unread = support?.unread ?? 0;
  const { data: withdrawals, reload: reloadWithdrawals } = useApi<{ pending: number }>(
    "/api/admin/withdrawals?summary=1",
    20_000,
  );
  useRealtime("admin", "refresh", reloadWithdrawals);
  const pendingWithdrawals = withdrawals?.pending ?? 0;

  // On narrow screens the menu scrolls sideways; keep the current page visible.
  useEffect(() => {
    const list = listRef.current;
    const current = list?.querySelector<HTMLElement>('[aria-current="page"]');
    if (list && current) {
      list.scrollLeft = current.offsetLeft - (list.clientWidth - current.offsetWidth) / 2;
    }
  }, [pathname]);

  return (
    <nav aria-label="Yönetim menüsü" className="min-w-0 border-b border-line lg:w-60 lg:shrink-0 lg:border-r lg:border-b-0">
      <div className="lg:sticky lg:top-16 lg:p-3">
        {/* lang="en" stops Turkish casing rules turning the i into İ */}
        <div lang="en" className="eyebrow hidden px-3 pt-2 pb-3 lg:block">Back Office</div>
        <ul ref={listRef} className="relative flex gap-1 overflow-x-auto p-2 lg:flex-col lg:p-0">
          {ITEMS.map(({ href, label, icon: Icon }) => {
            const active = href === "/admin" ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
            const badge = href === "/admin/destek" ? unread : href === "/admin/cekim-talepleri" ? pendingWithdrawals : 0;
            return (
              <li key={href} className="shrink-0">
                <Link
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={`flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-bold whitespace-nowrap ${
                    active ? "bg-gold text-black" : "text-ink hover:bg-gold/10 hover:text-gold"
                  }`}
                >
                  <Icon size={16} aria-hidden />
                  {label}
                  {badge > 0 && (
                    <span className="ml-auto rounded-full bg-alert px-1.5 text-[10px] font-black text-white">{badge}</span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
        <Link href="/" className="mt-4 hidden items-center gap-2 border-t border-line px-3 pt-3 text-xs font-bold text-ink/60 hover:text-gold lg:flex">
          <ArrowLeft size={14} aria-hidden /> Oyun ekranı
        </Link>
      </div>
    </nav>
  );
}
