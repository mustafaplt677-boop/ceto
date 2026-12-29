"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

export const STAGE_W = 960;
export const STAGE_H = 540;

/**
 * Fixed 960x540 stage scaled to fit the viewport.
 * Landscape screens (16:9 etc.) get it as is; portrait screens (9:16) get it rotated 90°
 * so the landscape layout fills the display instead of shrinking to a tiny strip.
 */
export function Stage({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<{ scale: number; rotate: boolean } | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const { clientWidth: w, clientHeight: h } = el;
      if (!w || !h) return;
      const rotate = h > w;
      setFit({ rotate, scale: rotate ? Math.min(h / STAGE_W, w / STAGE_H) : Math.min(w / STAGE_W, h / STAGE_H) });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, []);

  return (
    <div className="wt-viewport">
      <div ref={ref} className="wt-viewport-inner">
        <div
          id="wt-stage"
          className="wt-stage"
          data-rotated={fit?.rotate ? "" : undefined}
          style={{
            width: STAGE_W,
            height: STAGE_H,
            transform: `translate(-50%, -50%) rotate(${fit?.rotate ? 90 : 0}deg) scale(${fit?.scale ?? 1})`,
            visibility: fit ? "visible" : "hidden",
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
