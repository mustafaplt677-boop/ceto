import { Lock } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { SupportWorkspace } from "@/components/support/SupportWorkspace";
import { getSessionUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Canlı Destek" };

export default async function SupportPage() {
  const user = await getSessionUser();

  if (!user || user.role !== "admin") {
    return (
      <main className="grid min-h-[70vh] place-items-center px-4 py-10">
        <div className="panel max-w-md p-8 text-center">
          <Lock className="mx-auto text-gold" size={32} aria-hidden />
          <h1 className="mt-3 font-display text-xl font-bold text-gold">Yetkili Erişim</h1>
          <p className="mt-2 text-sm text-ink/70">
            Canlı destek paneli yalnızca yöneticiler içindir.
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
    <SupportWorkspace
      admin={{
        id: user.id,
        username: user.username,
        nickname: user.nickname,
        avatar: user.avatar,
      }}
    />
  );
}
