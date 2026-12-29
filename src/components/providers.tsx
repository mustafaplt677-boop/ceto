"use client";

import { CheckCircle2, Info, XCircle } from "lucide-react";
import { usePathname } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import type { SessionUser } from "@/lib/types";

type SessionValue = {
  me: SessionUser | null;
  /** Use after an action that changes the session (login, purchase, logout...). */
  setMe: (user: SessionUser | null) => void;
  /** Read before polling and pass to syncMe so that stale answers are ignored. */
  getVersion: () => number;
  syncMe: (user: SessionUser | null, version: number) => void;
};

type ToastKind = "success" | "error" | "info";
type Toast = { id: number; kind: ToastKind; message: string };
type ToastValue = Record<ToastKind, (message: string) => void>;

const SessionContext = createContext<SessionValue | null>(null);
const ToastContext = createContext<ToastValue | null>(null);

export function useSession() {
  const value = useContext(SessionContext);
  if (!value) throw new Error("useSession must be used inside <Providers>");
  return value;
}

export function useToast() {
  const value = useContext(ToastContext);
  if (!value) throw new Error("useToast must be used inside <Providers>");
  return value;
}

const sameUser = (a: SessionUser | null, b: SessionUser | null) =>
  a?.id === b?.id &&
  a?.balance === b?.balance &&
  a?.role === b?.role &&
  a?.nickname === b?.nickname &&
  a?.avatar === b?.avatar;

export function Providers({
  initialUser,
  children,
}: {
  initialUser: SessionUser | null;
  children: ReactNode;
}) {
  const [me, setUser] = useState(initialUser);
  const version = useRef(0);

  const setMe = useCallback((user: SessionUser | null) => {
    version.current += 1;
    setUser(user);
  }, []);
  const getVersion = useCallback(() => version.current, []);
  const syncMe = useCallback((user: SessionUser | null, requestVersion: number) => {
    if (requestVersion !== version.current) return;
    setUser((current) => (sameUser(current, user) ? current : user));
  }, []);

  const session = useMemo(() => ({ me, setMe, getVersion, syncMe }), [me, setMe, getVersion, syncMe]);

  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);
  const push = useCallback((kind: ToastKind, message: string) => {
    const id = nextId.current++;
    setToasts((list) => [...list.filter((t) => t.message !== message).slice(-3), { id, kind, message }]);
    window.setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), 4000);
  }, []);
  const toast = useMemo<ToastValue>(
    () => ({
      success: (m) => push("success", m),
      error: (m) => push("error", m),
      info: (m) => push("info", m),
    }),
    [push],
  );

  // Toasts render inside the scaled stage on the home page so they rotate/scale with it.
  const pathname = usePathname();
  const [stageHost, setStageHost] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const sync = () => setStageHost(document.getElementById("wt-stage"));
    sync();
    const frame = window.requestAnimationFrame(sync);
    return () => window.cancelAnimationFrame(frame);
  }, [pathname]);

  const toastStack = (
    <div
      aria-live="polite"
      className={
        stageHost
          ? "wt-toast-stack"
          : "pointer-events-none fixed inset-x-3 bottom-3 z-[90] flex flex-col items-center gap-2 sm:inset-x-auto sm:right-4 sm:items-end"
      }
    >
      {toasts.map((t) =>
        stageHost ? (
          <div key={t.id} role={t.kind === "error" ? "alert" : "status"} className={`wt-toast ${t.kind}`}>
            {t.kind === "success" && <CheckCircle2 size={14} aria-hidden />}
            {t.kind === "info" && <Info size={14} aria-hidden />}
            {t.kind === "error" && <XCircle size={14} aria-hidden />}
            <span>{t.message}</span>
          </div>
        ) : (
          <div
            key={t.id}
            role={t.kind === "error" ? "alert" : "status"}
            className={`pointer-events-auto flex max-w-sm animate-pop items-start gap-2 rounded-lg border px-4 py-3 text-sm font-semibold shadow-2xl ${
              t.kind === "error" ? "border-alert bg-[#220b0a] text-[#ffb3ae]" : "border-gold bg-[#171306] text-ink"
            }`}
          >
            {t.kind === "success" && <CheckCircle2 size={18} className="mt-px shrink-0 text-gold" />}
            {t.kind === "info" && <Info size={18} className="mt-px shrink-0 text-gold" />}
            {t.kind === "error" && <XCircle size={18} className="mt-px shrink-0 text-alert" />}
            <span>{t.message}</span>
          </div>
        ),
      )}
    </div>
  );

  return (
    <SessionContext.Provider value={session}>
      <ToastContext.Provider value={toast}>
        {children}
        {stageHost ? createPortal(toastStack, stageHost) : toastStack}
      </ToastContext.Provider>
    </SessionContext.Provider>
  );
}
