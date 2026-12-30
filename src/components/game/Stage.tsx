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

  // On phones held sideways the game takes over the whole screen automatically.
  useEffect(() => {
    if (!window.matchMedia("(pointer: coarse)").matches) return;
    const root = document.documentElement;
    if (!root.requestFullscreen) return;
    let entered = false;
    const onFullscreenChange = () => {
      if (document.fullscreenElement) entered = true;
    };
    const tryFullscreen = () => {
      if (entered || document.fullscreenElement) return;
      if (window.innerWidth <= window.innerHeight) return;
      try {
        const result = root.requestFullscreen({ navigationUI: "hide" });
        if (result && typeof result.catch === "function") result.catch(() => {});
      } catch {
        // Browsers that require a direct tap: the pointerdown listener retries.
      }
    };
    tryFullscreen();
    document.addEventListener("fullscreenchange", onFullscreenChange);
    window.addEventListener("pointerdown", tryFullscreen, { passive: true });
    window.addEventListener("orientationchange", tryFullscreen);
    return () => {
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      window.removeEventListener("pointerdown", tryFullscreen);
      window.removeEventListener("orientationchange", tryFullscreen);
    };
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
