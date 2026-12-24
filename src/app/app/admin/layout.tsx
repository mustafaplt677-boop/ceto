import { Lock } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { AdminNav } from "@/components/admin/AdminNav";
import { getSessionUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Back Office" };

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const user = await getSessionUser();

  // The API routes check the role again; this only decides what to render.
  if (!user || user.role !== "admin") {
    return (
      <main className="grid min-h-[60vh] place-items-center px-4 py-10">
        <div className="panel max-w-md p-8 text-center">
          <Lock className="mx-auto text-gold" size={32} aria-hidden />
          <h1 className="mt-3 font-display text-xl font-bold text-gold">Yetkili Erişim</h1>
          <p className="mt-2 text-sm text-ink/70">
            Bu alan yalnızca yöneticiler içindir.
            {!user && " Yönetici hesabınızla üst bardan giriş yapın."}
          </p>
          <Link href="/" className="btn btn-outline mt-5">
            Oyun ekranına dön
          </Link>
        </div>
      </main>
    );
  }

  return (
    <div className="mx-auto flex max-w-[1600px] flex-col lg:min-h-[calc(100vh-7.25rem)] lg:flex-row">
      <AdminNav />
      <main className="min-w-0 flex-1 p-3 md:p-5">{children}</main>
    </div>
  );
}
