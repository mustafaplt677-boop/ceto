"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Badge } from "@/components/ui";
import { api } from "@/lib/client";
import type { RoundRow } from "@/lib/types";

/**
 * Loads JSON from an admin endpoint, optionally refreshing on an interval.
 * `loading` is true until the data for the current URL has arrived; old rows stay visible.
 */
export function useApi<T>(url: string | null, refreshMs = 0) {
  const [state, setState] = useState<{ url: string | null; data: T | null; error: string | null }>({
    url: null,
    data: null,
    error: null,
  });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!url) return;
    let active = true;
    let timer = 0;
    const load = async () => {
      try {
        const data = await api<T>(url);
        if (active) setState({ url, data, error: null });
      } catch (error) {
        if (active) setState((s) => ({ url, data: s.data, error: (error as Error).message }));
      }
      if (active && refreshMs) timer = window.setTimeout(load, refreshMs);
    };
    load();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [url, refreshMs, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { data: state.data, error: state.error, loading: !!url && state.url !== url, reload };
}

export function useDebounced<T>(value: T, delay = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(id);
  }, [value, delay]);
  return debounced;
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="font-display text-2xl font-bold text-gold">{title}</h1>
        {description && <p className="text-sm text-ink/60">{description}</p>}
      </div>
      {actions}
    </div>
  );
}

export function MemberStatus({ status }: { status: "active" | "suspended" }) {
  return status === "active" ? <Badge tone="gold">Aktif</Badge> : <Badge tone="alert">Dondurulmuş</Badge>;
}

export function RoundStatus({ round }: { round: Pick<RoundRow, "status" | "phase" | "purchaseOpen"> }) {
  if (round.status === "cancelled") return <Badge tone="alert">İptal</Badge>;
  if (round.status === "drawn") {
    return round.phase === "ended" ? <Badge>Tamamlandı</Badge> : <Badge tone="alert">Sonuç</Badge>;
  }
  if (round.phase === "selection") {
    return round.purchaseOpen ? <Badge tone="gold">Seçimde</Badge> : <Badge tone="gold">Katılımda</Badge>;
  }
  return <Badge tone="gold">Çekiliş bekliyor</Badge>;
}
