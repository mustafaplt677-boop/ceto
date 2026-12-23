"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent, type InputHTMLAttributes } from "react";
import { api } from "@/lib/client";
import type { SessionUser } from "@/lib/types";
import {
  normalizePhone,
  validateFullName,
  validatePassword,
  validateUsername,
} from "@/lib/validation";
import { useSession, useToast } from "./providers";
import { Modal, Spinner } from "./ui";

function Field({ label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <label className="block">
      <span className="field-label">{label}</span>
      <input className="field" required {...props} />
    </label>
  );
}

function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-md border border-alert/60 bg-alert/10 px-3 py-2 text-sm text-[#ffb3ae]">
      {message}
    </p>
  );
}

const EMPTY_REGISTER = { username: "", password: "", fullName: "", phone: "" };

export function RegisterModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const { setMe } = useSession();
  const toast = useToast();
  const [form, setForm] = useState(EMPTY_REGISTER);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const bind = (key: keyof typeof EMPTY_REGISTER) => ({
    value: form[key],
    onChange: (e: { target: { value: string } }) => {
      setForm((f) => ({ ...f, [key]: e.target.value }));
      setError(null);
    },
  });

  async function submit(event: FormEvent) {
    event.preventDefault();
    const problem =
      validateUsername(form.username.trim()) ??
      validatePassword(form.password) ??
      validateFullName(form.fullName) ??
      (normalizePhone(form.phone) ? null : "Geçerli bir telefon numarası girin.");
    if (problem) return setError(problem);

    setBusy(true);
    try {
      const { user } = await api<{ user: SessionUser }>("/api/auth/register", form);
      setMe(user);
      setForm(EMPTY_REGISTER);
      onClose();
      toast.success(`Üyeliğiniz oluşturuldu. Hoş geldiniz, ${user.username}.`);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Üye Ol">
      <form onSubmit={submit} className="space-y-3" noValidate>
        <Field label="Kullanıcı adı" autoComplete="username" maxLength={20} {...bind("username")} />
        <Field label="Şifre" type="password" autoComplete="new-password" maxLength={72} placeholder="En az 6 karakter" {...bind("password")} />
        <Field label="İsim soyisim" autoComplete="name" maxLength={60} {...bind("fullName")} />
        <Field label="Telefon" type="tel" autoComplete="tel" inputMode="tel" maxLength={20} placeholder="05xx xxx xx xx" {...bind("phone")} />
        <FormError message={error} />
        <p className="text-xs text-ink/65">
          WoltTombala yalnızca eğlence amaçlıdır. <strong className="text-gold">Krediler paraya çevrilmez.</strong>
        </p>
        <button type="submit" className="btn btn-gold w-full" disabled={busy}>
          {busy && <Spinner size={14} />}
          Üyeliği Tamamla
        </button>
      </form>
    </Modal>
  );
}

const EMPTY_PASSWORD = { currentPassword: "", newPassword: "", repeat: "" };

export function PasswordModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState(EMPTY_PASSWORD);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const bind = (key: keyof typeof EMPTY_PASSWORD) => ({
    type: "password",
    value: form[key],
    onChange: (e: { target: { value: string } }) => {
      setForm((f) => ({ ...f, [key]: e.target.value }));
      setError(null);
    },
  });

  function close() {
    setForm(EMPTY_PASSWORD);
    setError(null);
    onClose();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const problem = validatePassword(form.newPassword);
    if (problem) return setError(problem);
    if (form.newPassword !== form.repeat) return setError("Yeni şifreler eşleşmiyor.");
    setBusy(true);
    try {
      await api("/api/auth/password", form);
      close();
      toast.success("Şifreniz güncellendi.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={close} title="Şifre Değiştir">
      <form onSubmit={submit} className="space-y-3" noValidate>
        <Field label="Mevcut şifre" autoComplete="current-password" {...bind("currentPassword")} />
        <Field label="Yeni şifre" autoComplete="new-password" placeholder="En az 6 karakter" {...bind("newPassword")} />
        <Field label="Yeni şifre (tekrar)" autoComplete="new-password" {...bind("repeat")} />
        <FormError message={error} />
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn btn-outline" onClick={close}>
            Vazgeç
          </button>
          <button type="submit" className="btn btn-gold" disabled={busy}>
            {busy && <Spinner size={14} />}
            Şifreyi Güncelle
          </button>
        </div>
      </form>
    </Modal>
  );
}
