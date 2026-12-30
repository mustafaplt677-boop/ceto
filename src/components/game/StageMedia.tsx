"use client";

import { useEffect, useRef, useState } from "react";

const ISTANBUL_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_TRIGGER_START = 2 * 60; // 00:02:00
const DAY_TRIGGER_WINDOW = 20; // seconds after each 30 minute boundary in which a showing starts
const DAY_TRIGGER_STEP = 30 * 60; // every 30 minutes: 00:02, 00:32, … 23:32
const PULSE_START = 23 * 3600 + 50 * 60; // 23:50:00
const PULSE_STEP = 30; // a showing every 30 seconds until 23:59
const LOOP_START = 23 * 3600 + 59 * 60; // 23:59:00
const LOOP_END_JAN1 = 10 * 60; // 00:10:00 on January 1
const FIREWORKS_END = 5 * 60; // 00:05:00 on January 1 (5 minute show)

export type HolidaySchedule = { fireworks: boolean; loop: boolean; trigger: string | null };

const IDLE: HolidaySchedule = { fireworks: false, loop: false, trigger: null };

/** New Year's Eve (Dec 31 → Jan 1, Europe/Istanbul) Santa video and fireworks schedule. */
export function holidaySchedule(now: number): HolidaySchedule {
  const d = new Date(now + ISTANBUL_OFFSET_MS);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth();
  const day = d.getUTCDate();
  const t = d.getUTCHours() * 3600 + d.getUTCMinutes() * 60 + d.getUTCSeconds() + d.getUTCMilliseconds() / 1000;

  if (month === 0 && day === 1) {
    return { fireworks: t < FIREWORKS_END, loop: t < LOOP_END_JAN1, trigger: null };
  }
  if (month !== 11 || day !== 31) return IDLE;

  if (t >= LOOP_START) return { fireworks: false, loop: true, trigger: null };

  if (t >= PULSE_START) {
    const elapsed = t - PULSE_START;
    return { fireworks: false, loop: false, trigger: `p-${year}-${Math.floor(elapsed / PULSE_STEP)}` };
  }

  if (t >= DAY_TRIGGER_START) {
    const elapsed = t - DAY_TRIGGER_START;
    const step = Math.floor(elapsed / DAY_TRIGGER_STEP);
    const inWindow = elapsed - step * DAY_TRIGGER_STEP < DAY_TRIGGER_WINDOW;
    return { fireworks: false, loop: false, trigger: inWindow ? `s-${year}-${step}` : null };
  }

  return IDLE;
}

type SlotMode = "image" | "penguin" | "santa" | "santa-loop";

// Module-level so the ref only runs on mount; muted + play() makes autoplay reliable after hydration.
function startVideo(el: HTMLVideoElement | null) {
  if (!el) return;
  el.muted = true;
  void el.play().catch(() => {});
}

/**
 * Penguin picture in the jackpot box. Before participants pick their numbers in each round
 * the picture is replaced by the penguin video once; when it ends the picture returns and
 * waits for the next round. Scheduled Santa showings take priority and restore the picture when done.
 */
export function StageMedia({ now, roundId, joining }: { now: number; roundId: number | null; joining: boolean }) {
  const sched = holidaySchedule(now);
  const [santa, setSanta] = useState<string | null>(null);
  const [penguin, setPenguin] = useState<number | null>(null);
  const lastTrigger = useRef<string | null>(null);
  const seenPenguin = useRef<number | null>(null);

  useEffect(() => {
    if (sched.loop) {
      setSanta((current) => (current === "loop" ? current : "loop"));
      return;
    }
    setSanta((current) => (current === "loop" ? null : current));
    if (sched.trigger && sched.trigger !== lastTrigger.current) {
      lastTrigger.current = sched.trigger;
      setSanta(sched.trigger);
    }
  }, [sched.loop, sched.trigger]);

  useEffect(() => {
    if (santa) return;
    if (joining && roundId !== null && seenPenguin.current !== roundId) {
      seenPenguin.current = roundId;
      setPenguin(roundId);
    }
  }, [santa, joining, roundId]);

  const mode: SlotMode =
    santa === "loop" ? "santa-loop" : santa ? "santa" : penguin !== null && penguin === roundId ? "penguin" : "image";

  return (
    <div className="media-slot" data-mode={mode}>
      {mode === "image" && <img className="media-fill media-penguin" src="/penguen.jpg" alt="Penguen maskot" />}
      {mode === "penguin" && (
        <video
          key={`penguen-${penguin}`}
          ref={startVideo}
          className="media-fill"
          src="/penguen.webm"
          autoPlay
          muted
          playsInline
          preload="auto"
          onEnded={() => setPenguin(null)}
          onError={() => setPenguin(null)}
        />
      )}
      {(mode === "santa" || mode === "santa-loop") && (
        <video
          key={mode === "santa-loop" ? "santa-loop" : `santa-${santa}`}
          ref={startVideo}
          className="media-fill"
          src="/noel-baba.webm"
          autoPlay
          muted
          playsInline
          loop={mode === "santa-loop"}
          preload="auto"
          onEnded={() => setSanta(null)}
          onError={() => setSanta(null)}
        />
      )}
    </div>
  );
}

type Particle = { x: number; y: number; vx: number; vy: number; life: number; decay: number; color: string; size: number };

const FIREWORK_COLORS = ["#ffd23f", "#ffe566", "#ff8f86", "#ff5c50", "#39d5ff", "#c9b6ff", "#35e27a", "#ffffff"];

/** Five minute New Year fireworks with a blinking "Mutlu Yıllar" greeting and an "NBÜ" heart. */
export function NewYearShow() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const W = 960;
    const H = 540;
    const DPR = 2;
    canvas.width = W * DPR;
    canvas.height = H * DPR;
    ctx.scale(DPR, DPR);

    const parts: Particle[] = [];
    let raf = 0;
    let last = performance.now();
    let spawnIn = 0;

    const burst = (x: number, y: number) => {
      const color = FIREWORK_COLORS[Math.floor(Math.random() * FIREWORK_COLORS.length)];
      const count = 44 + Math.floor(Math.random() * 24);
      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + Math.random() * 0.25;
        const speed = 1.1 + Math.random() * 3.4;
        parts.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: 1,
          decay: 0.009 + Math.random() * 0.012,
          color: Math.random() < 0.25 ? "#ffffff" : color,
          size: 1.4 + Math.random() * 1.8,
        });
      }
    };

    const frame = (time: number) => {
      const dt = Math.min(3, Math.max(0.2, (time - last) / 16.67));
      last = time;
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = "rgb(0 0 0 / 0.2)";
      ctx.fillRect(0, 0, W, H);

      spawnIn -= dt;
      if (spawnIn <= 0 && parts.length < 900) {
        spawnIn = 22 + Math.random() * 26;
        burst(110 + Math.random() * 740, 70 + Math.random() * 240);
      }

      ctx.globalCompositeOperation = "lighter";
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        p.vy += 0.045 * dt;
        p.vx *= 0.985;
        p.vy *= 0.985;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.life -= p.decay * dt;
        if (p.life <= 0) {
          parts.splice(i, 1);
          continue;
        }
        ctx.globalAlpha = Math.max(0, p.life);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="wt-ny-overlay" aria-hidden>
      <canvas ref={canvasRef} className="wt-ny-canvas" />
      <div className="wt-ny-text">
        <span className="wt-ny-title">Mutlu Yıllar</span>
        <span className="wt-ny-heart">
          <svg viewBox="0 0 140 132">
            <defs>
              <linearGradient id="wt-ny-heart-grad" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#ff7d8f" />
                <stop offset="1" stopColor="#e01f4f" />
              </linearGradient>
            </defs>
            <path
              d="M70 126 C24 92 6 66 6 42 C6 22 22 8 39 8 C52 8 63 16 70 29 C77 16 88 8 101 8 C118 8 134 22 134 42 C134 66 116 92 70 126 Z"
              fill="url(#wt-ny-heart-grad)"
              stroke="#ffd23f"
              strokeWidth="5"
            />
            <text x="70" y="68" textAnchor="middle" fill="#ffffff" fontSize="34" fontWeight="900">
              NBÜ
            </text>
          </svg>
        </span>
      </div>
    </div>
  );
}
