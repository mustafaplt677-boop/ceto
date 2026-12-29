"use client";

import {
  Banknote,
  ChevronDown,
  Coins,
  Headset,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Star,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "@/lib/client";
import { displayName } from "@/lib/avatars";
import { formatNumber } from "@/lib/format";
import type { SessionUser } from "@/lib/types";
import { LoginModal, PasswordModal, RegisterModal } from "./AuthModals";
import { PaymentModal } from "./PaymentModal";
import { useSession, useToast } from "./providers";
import { SupportModal } from "./SupportModal";
import { Spinner } from "./ui";
import { UserAvatar } from "./UserAvatar";
import { WithdrawModal } from "./WithdrawModal";

export const FOCUS_LOGIN_EVENT = "wt:focus-login";

function Brand() {
  return (
    <>
      <svg width="34" height="34" viewBox="0 0 34 34" aria-hidden>
        <rect x="1" y="1" width="32" height="32" rx="7" fill="#111" stroke="#d4af37" strokeWidth="1.5" />
        {[0, 1, 2].flatMap((row) =>
          [0, 1, 2].map((col) => (
            <rect
              key={`${row}-${col}`}
              x={7 + col * 7.2}
              y={7 + row * 7.2}
              width="5.6"
              height="5.6"
              rx="1.2"
              fill={row === 1 && col === 2 ? "#d6322b" : (row + col) % 2 === 0 ? "#d4af37" : "#5c4a1c"}
            />
          )),
        )}
      </svg>
      <span className="font-display text-xl font-bold tracking-wide whitespace-nowrap">
        <span className="text-ink">Wolt</span>
        <span className="text-gold">Tombala</span>
      </span>
    </>
  );
}

/** Classic header used by every page except the home stage. */
export function TopBar() {
  const { me } = useSession();
  const pathname = usePathname();

  if (pathname === "/") return null;

  return (
    <header className="z-40 border-b border-line bg-black md:sticky md:top-0">
      <div className="mx-auto flex max-w-[1600px] flex-col gap-2 px-3 py-2.5 md:h-16 md:flex-row md:items-center md:justify-between md:px-5 md:py-0">
        <Link href="/" className="flex items-center gap-2.5 self-start md:self-auto" aria-label="WoltTombala ana sayfa">
          <Brand />
        </Link>
        <div className="max-w-full self-end md:self-auto">{me ? <UserMenu user={me} /> : <LoginForm />}</div>
      </div>
    </header>
  );
}

/** Guest actions of the home stage top bar: login opens a modal, register opens the sign-up modal. */
export function HomeGuestAuth() {
  const [loginOpen, setLoginOpen] = useState(false);
  const [registerOpen, setRegisterOpen] = useState(false);

  useEffect(() => {
    const open = () => setLoginOpen(true);
    window.addEventListener(FOCUS_LOGIN_EVENT, open);
    return () => window.removeEventListener(FOCUS_LOGIN_EVENT, open);
  }, []);

  return (
    <div className="wt-auth">
      <button type="button" className="wt-auth-login" onClick={() => setLoginOpen(true)}>
        Giriş Yap
      </button>
      <button type="button" className="wt-auth-register" onClick={() => setRegisterOpen(true)}>
        Üye Ol
      </button>
      <LoginModal
        open={loginOpen}
        onClose={() => setLoginOpen(false)}
        onRegister={() => {
          setLoginOpen(false);
          setRegisterOpen(true);
        }}
      />
      <RegisterModal open={registerOpen} onClose={() => setRegisterOpen(false)} />
    </div>
  );
}

/** Profile chip + dropdown shown in the home stage top bar for signed-in users. */
export function HomeUserMenu({ user }: { user: SessionUser }) {
  return <UserMenu user={user} variant="home" />;
}

function LoginForm() {
  const router = useRouter();
  const { setMe } = useSession();
  const toast = useToast();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [registerOpen, setRegisterOpen] = useState(false);
  const usernameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const focus = () => {
      window.scrollTo({ top: 0, behavior: "smooth" });
      usernameRef.current?.focus({ preventScroll: true });
    };
    window.addEventListener(FOCUS_LOGIN_EVENT, focus);
    return () => window.removeEventListener(FOCUS_LOGIN_EVENT, focus);
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!username.trim() || !password) {
      toast.error("Kullanıcı adı ve şifre girin.");
      return;
    }
    setBusy(true);
    try {
      const { user } = await api<{ user: SessionUser }>("/api/auth/login", { username, password });
      setMe(user);
      toast.success(`Hoş geldiniz, ${user.username}.`);
      router.refresh();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <form onSubmit={submit} className="flex items-center justify-end gap-1.5 md:gap-2">
        <input
          ref={usernameRef}
          className="field !w-[104px] min-w-0 !px-2 sm:!w-40 sm:!px-3"
          aria-label="Kullanıcı adı"
          placeholder="Kullanıcı adı"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />
        <input
          type="password"
          className="field !w-[84px] min-w-0 !px-2 sm:!w-36 sm:!px-3"
          aria-label="Şifre"
          placeholder="Şifre"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <button type="submit" className="btn btn-gold !px-2.5 !text-xs sm:!px-4 sm:!text-sm" disabled={busy}>
          {busy && <Spinner size={14} />}
          Giriş Yap
        </button>
        <button type="button" className="btn btn-outline !px-2.5 !text-xs sm:!px-4 sm:!text-sm" onClick={() => setRegisterOpen(true)}>
          Üye Ol
        </button>
      </form>
      <RegisterModal open={registerOpen} onClose={() => setRegisterOpen(false)} />
    </>
  );
}

function UserMenu({ user, variant = "default" }: { user: SessionUser; variant?: "default" | "home" }) {
  const router = useRouter();
  const { setMe } = useSession();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [supportUnread, setSupportUnread] = useState(0);
  const menuRef = useRef<HTMLDivElement>(null);
  const home = variant === "home";

  const loadUnread = useCallback(async () => {
    try {
      const data = await api<{ unread: number }>("/api/support?summary=1");
      setSupportUnread(data.unread);
    } catch {
      // unread badge is best-effort
    }
  }, []);

  useEffect(() => {
    if (user.role !== "member") return;
    void loadUnread();
    const timer = window.setInterval(() => {
      void loadUnread();
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [user.role, loadUnread]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function logout() {
    setOpen(false);
    try {
      await api("/api/auth/logout", {});
      setMe(null);
      router.push("/");
      router.refresh();
      toast.info("Çıkış yapıldı.");
    } catch (error) {
      toast.error((error as Error).message);
    }
  }

  const itemClass = home
    ? "flex w-full items-center gap-2 px-3 py-1.5 text-left text-[11.5px] font-extrabold hover:bg-gold/10 hover:text-gold"
    : "flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm font-semibold hover:bg-gold/10 hover:text-gold";
  const headClass = home ? "border-b border-line/70 px-3 py-1.5 text-[10px] text-ink/65" : "border-b border-line px-4 py-2 text-xs text-ink/65";
  const dividerClass = home ? "border-line/70" : "border-line";
  const iconSize = home ? 13 : 15;

  const dropdown = open ? (
    <div
      role="menu"
      className={
        home
          ? "wt-dropdown absolute top-[calc(100%+6px)] right-0 z-50 w-56 animate-pop overflow-hidden"
          : "panel absolute top-[calc(100%+6px)] right-0 z-50 w-64 animate-pop overflow-hidden shadow-2xl"
      }
    >
      <div className={headClass}>
        {user.role === "member" && user.nickname ? (
          <>
            <span className="font-bold text-gold">{user.nickname}</span> · @{user.username}
          </>
        ) : (
          user.fullName
        )}
      </div>
      {user.role === "admin" && (
        <Link role="menuitem" href="/admin" className={itemClass} onClick={() => setOpen(false)}>
          <LayoutDashboard size={iconSize} /> Back Office
        </Link>
      )}
      {user.role === "member" && (
        <>
          <Link role="menuitem" href="/panel" className={itemClass} onClick={() => setOpen(false)}>
            <LayoutDashboard size={iconSize} /> Oyuncu Paneli
          </Link>
          <button
            type="button"
            role="menuitem"
            className={itemClass}
            onClick={() => {
              setOpen(false);
              setPaymentOpen(true);
            }}
          >
            <Wallet size={iconSize} /> Kredi Yükle / Ödeme Bildir
          </button>
          <button
            type="button"
            role="menuitem"
            className={itemClass}
            onClick={() => {
              setOpen(false);
              setWithdrawOpen(true);
            }}
          >
            <Banknote size={iconSize} /> Para Çek / Çekim Talebi
          </button>
          <button
            type="button"
            role="menuitem"
            className={itemClass}
            onClick={() => {
              setOpen(false);
              setSupportOpen(true);
            }}
          >
            <Headset size={iconSize} /> Canlı Destek
            {supportUnread > 0 && (
              <span className="ml-auto rounded-full bg-alert px-1.5 text-[10px] font-black text-white">{supportUnread}</span>
            )}
          </button>
        </>
      )}
      <button
        type="button"
        role="menuitem"
        className={itemClass}
        onClick={() => {
          setOpen(false);
          setPasswordOpen(true);
        }}
      >
        <KeyRound size={iconSize} /> Şifre Değiştir
      </button>
      <button type="button" role="menuitem" className={`${itemClass} border-t ${dividerClass}`} onClick={logout}>
        <LogOut size={iconSize} /> Çıkış Yap
      </button>
    </div>
  ) : null;

  const modals = (
    <>
      <PasswordModal open={passwordOpen} onClose={() => setPasswordOpen(false)} />
      {user.role === "member" && (
        <>
          <PaymentModal open={paymentOpen} onClose={() => setPaymentOpen(false)} />
          <WithdrawModal open={withdrawOpen} onClose={() => setWithdrawOpen(false)} />
          <SupportModal
            open={supportOpen}
            onClose={() => {
              setSupportOpen(false);
              void loadUnread();
            }}
          />
        </>
      )}
    </>
  );

  if (home) {
    return (
      <>
        {user.role === "admin" && (
          <Link href="/admin" className="wt-admin-link">
            <LayoutDashboard size={13} aria-hidden /> Back Office
          </Link>
        )}
        <div ref={menuRef} className="relative">
          <button
            type="button"
            className="profile"
            aria-haspopup="menu"
            aria-expanded={open}
            aria-label="Profil menüsü"
            onClick={() => setOpen((v) => !v)}
          >
            <UserAvatar avatar={user.avatar} size={26} className="wt-profile-avatar" />
            <span>
              {user.role === "member" ? displayName(user.nickname, user.username) : user.username}
              <small>
                <Star size={10} fill="currentColor" aria-hidden /> {formatNumber(user.balance)} Puan
              </small>
            </span>
            <ChevronDown size={13} aria-hidden />
          </button>
          {user.role === "member" && supportUnread > 0 && (
            <span className="wt-unread" aria-label={`${supportUnread} okunmamış destek mesajı`}>
              {supportUnread}
            </span>
          )}
          {dropdown}
        </div>
        {modals}
      </>
    );
  }

  return (
    <div className="flex items-center justify-end gap-2 md:gap-3">
      <div className="min-w-0 text-right leading-tight">
        <div className="truncate text-sm font-extrabold text-gold">
          {user.role === "member" ? displayName(user.nickname, user.username) : user.username}
        </div>
        <div className="text-[11px] text-ink/60">
          {user.role === "admin" ? "Yönetici" : user.nickname ? `@${user.username}` : "Üye"}
        </div>
      </div>
      {user.role === "admin" && (
        <Link href="/admin" className="btn btn-gold !gap-1.5 !px-2.5 !text-xs sm:!px-3 sm:!text-sm">
          <LayoutDashboard size={15} aria-hidden /> Back Office
        </Link>
      )}
      <div className="flex h-9 items-center gap-1.5 rounded-md border border-line bg-panel px-3" title="Eğlence kredisi bakiyesi">
        <Coins size={15} className="text-gold" aria-hidden />
        <span className="text-sm font-extrabold tabular-nums">{formatNumber(user.balance)}</span>
        <span className="text-xs text-ink/60">kredi</span>
      </div>
      <div ref={menuRef} className="relative">
        <button
          type="button"
          className="btn btn-outline !gap-1 !px-1.5"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label="Profil menüsü"
          onClick={() => setOpen((v) => !v)}
        >
          <UserAvatar avatar={user.avatar} size={24} />
          <ChevronDown size={14} />
        </button>
        {user.role === "member" && supportUnread > 0 && (
          <span className="pointer-events-none absolute -top-1.5 -right-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-alert px-1 text-[10px] font-black text-white">
            {supportUnread}
          </span>
        )}
        {dropdown}
      </div>
      {modals}
    </div>
  );
}
