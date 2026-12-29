"use client";

import { Gamepad2, Gift, ShieldCheck, Zap } from "lucide-react";
import { usePathname } from "next/navigation";

export function SiteFooter() {
  const pathname = usePathname();

  if (pathname !== "/") {
    return (
      <footer className="border-t border-line px-4 py-4 text-center text-xs text-ink/60">
        © WoltTombala · Yalnızca eğlence amaçlıdır
      </footer>
    );
  }

  return (
    <footer className="home-footer">
      <div className="home-footer-glow" aria-hidden />
      <svg className="home-footer-skyline" viewBox="0 0 640 110" preserveAspectRatio="none" aria-hidden focusable="false">
        <g fill="#0a1240">
          <rect x="0" y="58" width="42" height="52" />
          <rect x="46" y="42" width="30" height="68" />
          <rect x="80" y="66" width="52" height="44" />
          <rect x="136" y="50" width="26" height="60" />
          <rect x="166" y="70" width="58" height="40" />
          <rect x="228" y="38" width="24" height="72" />
          <rect x="256" y="58" width="40" height="52" />
          <path d="M310 110 V64 q8 -18 16 -18 v-8 h8 v-16 l5 -9 5 9 v16 h8 v18 q8 0 16 18 v46 Z" />
          <rect x="366" y="52" width="34" height="58" />
          <rect x="404" y="70" width="50" height="40" />
          <rect x="458" y="44" width="28" height="66" />
          <rect x="490" y="62" width="54" height="48" />
          <rect x="548" y="48" width="32" height="62" />
          <rect x="584" y="66" width="56" height="44" />
        </g>
        <g fill="#ffd23f" opacity="0.55">
          <rect x="54" y="52" width="4" height="5" />
          <rect x="66" y="52" width="4" height="5" />
          <rect x="54" y="66" width="4" height="5" />
          <rect x="142" y="58" width="4" height="5" />
          <rect x="152" y="58" width="4" height="5" />
          <rect x="234" y="48" width="4" height="5" />
          <rect x="234" y="62" width="4" height="5" />
          <rect x="324" y="82" width="5" height="9" />
          <rect x="338" y="82" width="5" height="9" />
          <rect x="374" y="62" width="4" height="5" />
          <rect x="388" y="62" width="4" height="5" />
          <rect x="466" y="54" width="4" height="5" />
          <rect x="476" y="54" width="4" height="5" />
        </g>
      </svg>
      <div className="home-footer-inner">
        <span className="home-footer-logo">Wolt</span>
        <div className="home-footer-features">
          <span>
            <ShieldCheck size={18} aria-hidden /> Güvenli Oyun
          </span>
          <span>
            <Zap size={18} aria-hidden /> Adil Çekiliş
          </span>
          <span>
            <Gift size={18} aria-hidden /> Gerçek Ödüller
          </span>
        </div>
        <a href="#oyun-tablosu" className="home-footer-cta">
          <Gamepad2 size={18} aria-hidden /> Hemen Oyna!
        </a>
      </div>
    </footer>
  );
}
