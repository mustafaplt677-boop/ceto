import "@fontsource-variable/cinzel";
import "@fontsource-variable/manrope";
import "@fontsource-variable/nunito";
import "./globals.css";
import type { Metadata, Viewport } from "next";
import { unstable_rethrow } from "next/navigation";
import type { ReactNode } from "react";
import { Providers } from "@/components/providers";
import { SiteFooter } from "@/components/SiteFooter";
import { TopBar } from "@/components/TopBar";
import { getSessionUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: { default: "WoltTombala", template: "%s · WoltTombala" },
  description: "Eğlence kredisiyle oynanan çevrim içi tombala.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#050a24",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const user = await getSessionUser().catch((error) => {
    unstable_rethrow(error);
    console.error(error);
    return null;
  });

  return (
    <html lang="tr">
      <body className="flex min-h-screen flex-col font-sans antialiased">
        <Providers initialUser={user}>
          <TopBar />
          <div className="flex-1">{children}</div>
          <SiteFooter />
        </Providers>
      </body>
    </html>
  );
}
