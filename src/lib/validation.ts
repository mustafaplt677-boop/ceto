/** Shared between the client forms and the API routes. Each validator returns an error or null. */

const USERNAME_RE = /^[A-Za-z0-9_.]{3,20}$/;
const FULL_NAME_RE = /^[\p{L}][\p{L} .'-]{2,59}$/u;
const RESERVED = new Set(["admin", "yonetici", "sistem", "wolttombala", "destek", "moderator"]);

export function validateUsername(value: string) {
  if (!USERNAME_RE.test(value)) {
    return "Kullanıcı adı 3-20 karakter olmalı; İngilizce harf, rakam, nokta ve alt çizgi kullanılabilir.";
  }
  if (RESERVED.has(value.toLowerCase())) return "Bu kullanıcı adı kullanılamaz.";
  return null;
}

export function validatePassword(value: string) {
  if (value.length < 6 || value.length > 72) return "Şifre 6-72 karakter olmalıdır.";
  return null;
}

export function validateFullName(value: string) {
  if (!FULL_NAME_RE.test(value.trim()) || !value.trim().includes(" ")) {
    return "Lütfen isim ve soyisminizi girin.";
  }
  return null;
}

/** Returns a normalised phone number (e.g. 05321234567) or null when invalid. */
export function normalizePhone(value: string) {
  if (!/^[\d\s()+-]+$/.test(value)) return null;
  let digits = value.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("90")) digits = `0${digits.slice(2)}`;
  if (digits.length === 10 && digits.startsWith("5")) digits = `0${digits}`;
  return digits.length >= 10 && digits.length <= 13 ? digits : null;
}
