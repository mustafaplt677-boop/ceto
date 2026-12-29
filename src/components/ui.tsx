"use client";

import { ChevronLeft, ChevronRight, Inbox, Loader2, TriangleAlert, X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { formatNumber } from "@/lib/format";

const overlayStack: symbol[] = [];

/** On the home page overlays mount inside the scaled stage so they rotate and scale with it. */
function overlayHost(): HTMLElement {
  return document.getElementById("wt-stage") ?? document.body;
}

/** Escape closes the top-most overlay, the page behind stops scrolling, focus is restored. */
function useOverlay(open: boolean, onClose: () => void, focusFirstField: boolean) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const token = Symbol();
    overlayStack.push(token);
    const previous = document.activeElement as HTMLElement | null;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && overlayStack[overlayStack.length - 1] === token) {
        closeRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    const field = focusFirstField
      ? panelRef.current?.querySelector<HTMLElement>("[data-autofocus], input, select, textarea")
      : null;
    (field ?? panelRef.current)?.focus();

    return () => {
      window.removeEventListener("keydown", onKey);
      overlayStack.splice(overlayStack.indexOf(token), 1);
      if (overlayStack.length === 0) document.body.style.overflow = "";
      previous?.focus?.();
    };
  }, [open, focusFirstField]);

  return panelRef;
}

export function Modal({
  open,
  onClose,
  title,
  children,
  wide = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  wide?: boolean;
}) {
  const panelRef = useOverlay(open, onClose, true);
  const titleId = useId();
  if (!open) return null;
  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex overflow-y-auto bg-black/80 p-3 backdrop-blur-sm"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`panel m-auto w-full ${wide ? "max-w-2xl" : "max-w-md"} animate-pop shadow-[0_0_60px_rgba(212,175,55,0.16)] outline-none`}
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <h2 id={titleId} className="font-display text-lg font-bold text-gold">
            {title}
          </h2>
          <button type="button" onClick={onClose} className="rounded p-1 text-ink/70 hover:text-gold" aria-label="Kapat">
            <X size={18} />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>,
    overlayHost(),
  );
}

export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel = "Onayla",
  danger = false,
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal open={open} onClose={() => !busy && onCancel()} title={title}>
      <div className="text-sm leading-relaxed">{children}</div>
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" className="btn btn-outline" onClick={onCancel} disabled={busy}>
          Vazgeç
        </button>
        <button
          type="button"
          data-autofocus
          className={`btn ${danger ? "btn-danger" : "btn-gold"}`}
          onClick={onConfirm}
          disabled={busy}
        >
          {busy && <Spinner size={14} />}
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

export function Drawer({
  open,
  onClose,
  title,
  subtitle,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
}) {
  const panelRef = useOverlay(open, onClose, false);
  if (!open) return null;
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/70"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        className="flex h-full w-full max-w-[540px] animate-slide flex-col border-l border-line bg-panel shadow-2xl outline-none"
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
          <div className="min-w-0">
            <h2 className="truncate font-display text-lg font-bold text-gold">{title}</h2>
            {subtitle && <div className="text-xs text-ink/65">{subtitle}</div>}
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 text-ink/70 hover:text-gold" aria-label="Kapat">
            <X size={20} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-4">{children}</div>
      </div>
    </div>,
    overlayHost(),
  );
}

export function Spinner({ size = 18 }: { size?: number }) {
  return <Loader2 size={size} className="animate-spin" aria-hidden />;
}

export function Loading({ label = "Yükleniyor…" }: { label?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-2 py-10 text-sm text-ink/70">
      <Spinner />
      {label}
    </div>
  );
}

export function EmptyState({
  title,
  text,
  icon,
  action,
}: {
  title: string;
  text?: string;
  icon?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-10 text-center">
      <div className="rounded-full border border-line p-3 text-gold">{icon ?? <Inbox size={22} />}</div>
      <p className="font-bold text-gold">{title}</p>
      {text && <p className="max-w-sm text-sm text-ink/60">{text}</p>}
      {action}
    </div>
  );
}

export function ErrorNote({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2 border-b border-alert/60 bg-alert/10 px-4 py-2 text-sm text-[#ffb3ae]">
      <TriangleAlert size={16} />
      <span>{message}</span>
      {onRetry && (
        <button type="button" className="btn btn-outline btn-sm ml-auto" onClick={onRetry}>
          Tekrar dene
        </button>
      )}
    </div>
  );
}

export function TableSkeleton({ rows = 8, cols }: { rows?: number; cols: number }) {
  return (
    <>
      {Array.from({ length: rows }, (_, r) => (
        <tr key={r} aria-hidden>
          {Array.from({ length: cols }, (_, c) => (
            <td key={c}>
              <div className="my-1 h-3 animate-pulse rounded bg-line/50" style={{ width: `${45 + ((r * 7 + c * 13) % 50)}%` }} />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

const TONES = {
  gold: "border-gold/60 bg-gold/10 text-gold",
  muted: "border-line text-ink/70",
  alert: "border-alert/70 bg-alert/15 text-[#ff928b]",
};

export function Badge({ tone = "muted", children }: { tone?: keyof typeof TONES; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center rounded border px-1.5 py-px text-[11px] font-bold ${TONES[tone]}`}>
      {children}
    </span>
  );
}

export function Pagination({
  page,
  pageSize,
  total,
  onPage,
  onPageSize,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
  onPageSize?: (size: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-3 py-2 text-xs text-ink/75">
      <span className="tabular-nums">
        {formatNumber(from)}–{formatNumber(Math.min(total, page * pageSize))} / {formatNumber(total)} kayıt
      </span>
      <div className="flex items-center gap-2">
        {onPageSize && (
          <select
            aria-label="Sayfa boyutu"
            className="field !h-8 !w-auto !text-xs"
            value={pageSize}
            onChange={(e) => onPageSize(Number(e.target.value))}
          >
            {[10, 25, 50, 100].map((n) => (
              <option key={n} value={n}>
                {n} / sayfa
              </option>
            ))}
          </select>
        )}
        <button type="button" className="btn btn-outline btn-sm !px-2" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Önceki sayfa">
          <ChevronLeft size={14} />
        </button>
        <span className="tabular-nums">
          {page} / {pages}
        </span>
        <button type="button" className="btn btn-outline btn-sm !px-2" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Sonraki sayfa">
          <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
}
