"use client";

import { usePathname } from "next/navigation";

export function SiteFooter() {
  const pathname = usePathname();

  // The home page is a full-viewport stage; it has no footer.
  if (pathname === "/") return null;

  return (
    <footer className="border-t border-line px-4 py-4 text-center text-xs text-ink/60">
      © WoltTombala · Yalnızca eğlence amaçlıdır
    </footer>
  );
}
