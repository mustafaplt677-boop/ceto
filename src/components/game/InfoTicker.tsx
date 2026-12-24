"use client";

import { ExternalLink } from "lucide-react";

/** Two-line vertical marquee that scrolls the active rules upward across the header area. */
export function InfoTicker({ rules, infoUrl }: { rules: string[]; infoUrl?: string }) {
  const duration = Math.min(90, Math.max(14, rules.length * 4));

  return (
    <div>
      {rules.length ? (
        <div className="info-ticker" title="Bilgilendirme kuralları">
          <div className="info-ticker-track" style={{ animationDuration: `${duration}s` }}>
            {[0, 1].map((copy) => (
              <div key={copy} aria-hidden={copy === 1 || undefined}>
                {rules.map((rule, index) => (
                  <div key={`${copy}-${index}`} className="info-ticker-line" title={rule}>
                    <span className="info-ticker-bullet" aria-hidden />
                    <span className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap">{rule}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="info-ticker info-ticker-empty">Henüz bilgilendirme kuralı eklenmedi.</div>
      )}
      {infoUrl && (
        <a
          href={infoUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-1 inline-flex items-center gap-1 text-[11px] font-extrabold text-gold underline-offset-2 hover:underline"
        >
          Detaylı Bilgilendirme <ExternalLink size={11} aria-hidden />
        </a>
      )}
    </div>
  );
}
