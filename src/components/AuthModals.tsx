"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent, type InputHTMLAttributes } from "react";
import { AVATAR_OPTIONS, displayName } from "@/lib/avatars";
import { api } from "@/lib/client";
import type { SessionUser } from "@/lib/types";
import {
  normalizeTrMobile,
  validateBirthDate,
  validateEmail,
  validateNamePart,
  validateNickname,
  validatePassword,
  validateTcKimlikNo,
  validateUsername,
} from "@/lib/validation";
import { useSession, useToast } from "./providers";
import { Modal, Spinner } from "./ui";
import { UserAvatar } from "./UserAvatar";

function Field({
  label,
  required = true,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string; required?: boolean }) {
  return (
    <label className="block">
      <span className="field-label">{label}</span>
      <input className="field" required={required} {...props} />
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

const EMPTY_REGISTER = {
  firstName: "",
  lastName: "",
  username: "",
  nickname: "",
  avatar: "bay",
  email: "",
  password: "",
  phone: "",
  tcKimlikNo: "",
  birthDate: "",
};

function formatPhoneInput(value: string) {
  let digits = value.replace(/\D/g, "");
  if (digits.startsWith("90") && digits.length > 10) digits = digits.slice(2);
  if (digits.startsWith("0")) digits = digits.slice(1);
  digits = digits.slice(0, 10);
  return [digits.slice(0, 3), digits.slice(3, 6), digits.slice(6, 8), digits.slice(8, 10)]
    .filter(Boolean)
    .join(" ");
}

function formatBirthDateInput(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 8);
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4, 8)].filter(Boolean).join(".");
}

export function RegisterModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const { setMe } = useSession();
  const toast = useToast();
  const [form, setForm] = useState(EMPTY_REGISTER);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const update = (key: keyof typeof EMPTY_REGISTER, value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    setError(null);
  };

  const bind = (key: keyof typeof EMPTY_REGISTER) => ({
    value: form[key],
    onChange: (e: { target: { value: string } }) => update(key, e.target.value),
  });

  async function submit(event: FormEvent) {
    event.preventDefault();
    const problem =
      validateUsername(form.username.trim()) ??
      validateNamePart(form.firstName.trim(), "Ad") ??
      validateNamePart(form.lastName.trim(), "Soyad") ??
      validateNickname(form.nickname) ??
      validateEmail(form.email.trim()) ??
      validatePassword(form.password) ??
      (normalizeTrMobile(form.phone) ? null : "Geçerli bir cep telefonu numarası girin (+90 5XX XXX XX XX).") ??
      validateTcKimlikNo(form.tcKimlikNo) ??
      validateBirthDate(form.birthDate);
    if (problem) return setError(problem);

    setBusy(true);
    try {
      const { user } = await api<{ user: SessionUser }>("/api/auth/register", {
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        username: form.username.trim(),
        nickname: form.nickname.trim(),
        avatar: form.avatar,
        email: form.email.trim(),
        password: form.password,
        phone: `+90${form.phone.replace(/\D/g, "")}`,
        tcKimlikNo: form.tcKimlikNo,
        birthDate: form.birthDate,
      });
      setMe(user);
      setForm(EMPTY_REGISTER);
      onClose();
      toast.success(`Üyeliğiniz oluşturuldu. Hoş geldiniz, ${displayName(user.nickname, user.username)}.`);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Hızlıca Kayıt Olun">
      <form onSubmit={submit} className="space-y-3" noValidate>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Ad" autoComplete="given-name" maxLength={40} required={false} {...bind("firstName")} />
          <Field label="Soyad" autoComplete="family-name" maxLength={40} required={false} {...bind("lastName")} />
        </div>
        <Field label="Kullanıcı Adı *" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={20} {...bind("username")} />
        <Field
          label="Rumuz (isteğe bağlı)"
          autoComplete="nickname"
          maxLength={24}
          placeholder="Sohbette görünecek ad (2-24 karakter)"
          required={false}
          {...bind("nickname")}
        />
        <div>
          <span className="field-label">Avatar</span>
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Avatar seçimi">
            {AVATAR_OPTIONS.map((option) => {
              const active = form.avatar === option.key;
              return (
                <button
                  key={option.key}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => update("avatar", option.key)}
                  className={`flex items-center gap-2 rounded-md border px-2.5 py-2 text-left transition ${
                    active ? "border-gold bg-gold/15" : "border-line bg-black hover:border-gold/50"
                  }`}
                >
                  <UserAvatar avatar={option.key} size={38} className={active ? "ring-2 ring-gold/60" : ""} />
                  <span className="min-w-0">
                    <span className={`block text-xs font-extrabold ${active ? "text-gold" : "text-ink/85"}`}>
                      {option.label}
                    </span>
                    <span className="block text-[10px] leading-tight text-ink/50">{option.description}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        <Field label="E-posta *" type="email" autoComplete="email" maxLength={254} placeholder="ornek@eposta.com" {...bind("email")} />
        <Field label="Şifre *" type="password" autoComplete="new-password" maxLength={72} placeholder="En az 6 karakter" {...bind("password")} />
        <label className="block">
          <span className="field-label">Telefon *</span>
          <div className="flex gap-2">
            <span className="inline-flex h-9 shrink-0 items-center rounded-md border border-line bg-black px-3 text-sm font-bold text-ink/75">
              +90
            </span>
            <input
              className="field min-w-0 flex-1"
              required
              type="tel"
              autoComplete="tel-national"
              inputMode="tel"
              maxLength={13}
              placeholder="5XX XXX XX XX"
              value={form.phone}
              onChange={(e) => update("phone", formatPhoneInput(e.target.value))}
            />
          </div>
        </label>
        <Field
          label="TC Kimlik No (11 haneli)"
          inputMode="numeric"
          maxLength={11}
          placeholder="11 haneli"
          required={false}
          value={form.tcKimlikNo}
          onChange={(e) => update("tcKimlikNo", e.target.value.replace(/\D/g, "").slice(0, 11))}
        />
        <Field
          label="Doğum tarihinizi girin"
          inputMode="numeric"
          autoComplete="bday"
          maxLength={10}
          placeholder="gg.aa.yyyy"
          required={false}
          value={form.birthDate}
          onChange={(e) => update("birthDate", formatBirthDateInput(e.target.value))}
        />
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

export function LoginModal({
  open,
  onClose,
  onRegister,
}: {
  open: boolean;
  onClose: () => void;
  onRegister: () => void;
}) {
  const router = useRouter();
  const { setMe } = useSession();
  const toast = useToast();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!username.trim() || !password) return setError("Kullanıcı adı ve şifre girin.");
    setBusy(true);
    setError(null);
    try {
      const { user } = await api<{ user: SessionUser }>("/api/auth/login", { username, password });
      setMe(user);
      setUsername("");
      setPassword("");
      onClose();
      toast.success(`Hoş geldiniz, ${user.username}.`);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Giriş Yap">
      <form onSubmit={submit} className="space-y-3" noValidate>
        <Field
          label="Kullanıcı Adı"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          value={username}
          onChange={(e) => {
            setUsername(e.target.value);
            setError(null);
          }}
        />
        <Field
          label="Şifre"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            setError(null);
          }}
        />
        <FormError message={error} />
        <button type="submit" className="btn btn-gold w-full" disabled={busy}>
          {busy && <Spinner size={14} />}
          Giriş Yap
        </button>
        <p className="text-center text-xs text-ink/65">
          Hesabınız yok mu?{" "}
          <button type="button" className="font-extrabold text-gold underline" onClick={onRegister}>
            Hızlıca Kayıt Olun
          </button>
        </p>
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
