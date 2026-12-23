"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { EmptyState, Loading } from "@/components/ui";
import { formatNumber } from "@/lib/format";

export type Series = { name: string; color: string };
export type ChartPoint = { label: string; title: string; values: number[] };

function niceStep(range: number) {
  const raw = range / 4;
  const magnitude = 10 ** Math.floor(Math.log10(raw || 1));
  const normalised = raw / magnitude;
  const step = normalised <= 1 ? 1 : normalised <= 2 ? 2 : normalised <= 5 ? 5 : 10;
  return Math.max(1, step * magnitude);
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

const HEIGHT = 210;
const PAD = { top: 8, right: 4, bottom: 22, left: 52 };

/** Grouped bar chart; bars below zero hang from the baseline. */
function Bars({
  data,
  series,
  negativeColor,
}: {
  data: ChartPoint[];
  series: Series[];
  negativeColor?: string;
}) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<number | null>(null);

  const values = data.flatMap((d) => d.values);
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...values);
  const step = niceStep(max - min || 10);
  const low = Math.floor(min / step) * step;
  const high = Math.max(low + step, Math.ceil(max / step) * step);
  const ticks = Array.from({ length: Math.round((high - low) / step) + 1 }, (_, i) => low + i * step);

  const plotWidth = Math.max(0, width - PAD.left - PAD.right);
  const plotHeight = HEIGHT - PAD.top - PAD.bottom;
  const y = (value: number) => PAD.top + ((high - value) / (high - low)) * plotHeight;
  const band = data.length ? plotWidth / data.length : 0;
  const barWidth = Math.max(1, (band * 0.72) / series.length);
  const labelEvery = Math.max(1, Math.ceil(data.length / Math.max(1, Math.floor(plotWidth / 46))));
  const point = hover === null ? null : data[hover];

  return (
    <div ref={ref} className="relative" style={{ height: HEIGHT }}>
      {width > 0 && (
        <svg width={width} height={HEIGHT} role="img" aria-label={series.map((s) => s.name).join(", ")} onMouseLeave={() => setHover(null)}>
          {ticks.map((tick) => (
            <g key={tick}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} stroke="#5c4a1c" strokeOpacity={tick === 0 ? 0.9 : 0.35} />
              <text x={PAD.left - 6} y={y(tick) + 3.5} textAnchor="end" fontSize="10" fill="#9c8a52">
                {formatNumber(tick)}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const x = PAD.left + i * band;
            return (
              <g key={i} onMouseEnter={() => setHover(i)}>
                <rect x={x} y={PAD.top} width={band} height={plotHeight} fill={hover === i ? "rgba(212,175,55,0.08)" : "transparent"} />
                {d.values.map((value, s) => (
                  <rect
                    key={s}
                    x={x + band * 0.14 + s * barWidth}
                    y={value >= 0 ? y(value) : y(0)}
                    width={Math.max(1, barWidth - 1)}
                    height={Math.abs(y(value) - y(0))}
                    rx={1.5}
                    fill={value < 0 && negativeColor ? negativeColor : series[s].color}
                  />
                ))}
                {i % labelEvery === 0 && (
                  <text x={x + band / 2} y={HEIGHT - 6} textAnchor="middle" fontSize="10" fill="#9c8a52">
                    {d.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}
      {point && hover !== null && (
        <div
          className="pointer-events-none absolute top-1 z-10 -translate-x-1/2 rounded-md border border-gold bg-black px-2.5 py-1.5 text-xs whitespace-nowrap shadow-xl"
          style={{ left: Math.min(Math.max(PAD.left + hover * band + band / 2, 80), width - 80) }}
        >
          <div className="font-bold text-gold">{point.title}</div>
          {series.map((s, i) => (
            <div key={s.name} className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-sm" style={{ background: point.values[i] < 0 && negativeColor ? negativeColor : s.color }} />
              {s.name}: <span className="font-bold tabular-nums">{formatNumber(point.values[i])}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ChartCard({
  title,
  subtitle,
  data,
  series,
  negativeColor,
  legend,
}: {
  title: string;
  subtitle: string;
  /** null while loading */
  data: ChartPoint[] | null;
  series: Series[];
  negativeColor?: string;
  legend?: ReactNode;
}) {
  const empty = data && data.every((d) => d.values.every((v) => v === 0));
  return (
    <section className="panel min-w-0 p-4">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-extrabold text-gold">{title}</h2>
          <p className="text-xs text-ink/55">{subtitle}</p>
        </div>
        <div className="flex flex-wrap gap-3 text-xs font-semibold text-ink/75">
          {legend ??
            series.map((s) => (
              <span key={s.name} className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />
                {s.name}
              </span>
            ))}
        </div>
      </div>
      {!data ? (
        <div style={{ height: HEIGHT }}>
          <Loading />
        </div>
      ) : empty ? (
        <div style={{ height: HEIGHT }}>
          <EmptyState title="Henüz veri yok" text="Satışlar gerçekleştikçe grafik dolacak." />
        </div>
      ) : (
        <Bars data={data} series={series} negativeColor={negativeColor} />
      )}
    </section>
  );
}
