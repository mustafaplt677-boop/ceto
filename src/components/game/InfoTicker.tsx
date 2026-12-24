"use client";

import { ExternalLink } from "lucide-react";
import { useEffect, useState } from "react";

const PAGE_SIZE = 2;
const ROTATE_MS = 5000;

/** Shows the active rules two at a time and advances to the next pair every 5 seconds. */
export function InfoTicker({ rules, infoUrl }: { rules: string[]; infoUrl?: string }) {
  const [page, setPage] = useState(0);
  const ruleKey = rules.join("\u0000");
  const totalPages = Math.ceil(rules.length / PAGE_SIZE);
  const pageIndex = totalPages > 0 ? page % totalPages : 0;
  const visible = rules.slice(pageIndex * PAGE_SIZE, pageIndex * PAGE_SIZE + PAGE_SIZE);
  const cycling = totalPages > 1;

  useEffect(() => {
    setPage(0);
  }, [ruleKey]);

  useEffect(() => {
    if (totalPages <= 1) return;
    const timer = window.setInterval(() => {
      setPage((current) => (current + 1) % totalPages);
    }, ROTATE_MS);
    return () => window.clearInterval(timer);
  }, [ruleKey, totalPages]);

  return (
    <div>
      {rules.length ? (
        <div className="info-ticker" title="Bilgilendirme kuralları">
          <div key={pageIndex} className={`info-ticker-page ${cycling ? "info-ticker-page-cycle" : ""}`}>
            {visible.map((rule, offset) => {
              const index = pageIndex * PAGE_SIZE + offset;
              return (
                <div key={`${pageIndex}-${index}`} className="info-ticker-line" title={rule}>
                  <span className="info-ticker-bullet" aria-hidden />
                  <span className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap">{rule}</span>
                </div>
              );
            })}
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
