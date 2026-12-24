/** Shared between the client forms and the API routes. Each validator returns an error or null. */

const USERNAME_RE = /^[A-Za-z0-9_.]{3,20}$/;
const FULL_NAME_RE = /^[\p{L}][\p{L} .'-]{2,59}$/u;
const NAME_PART_RE = /^[\p{L}][\p{L} .'-]{1,39}$/u;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const RESERVED = new Set(["admin", "yonetici", "sistem", "wolttombala", "destek", "moderator"]);
const NICKNAME_RE = /^[\p{L}\p{N}_. -]+$/u;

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

/** Optional display nickname (rumuz): empty is allowed, otherwise 2-24 letters/numbers. */
export function validateNickname(value: string) {
  const nickname = value.trim().replace(/\s+/g, " ");
  if (!nickname) return null;
  if (nickname.length < 2 || nickname.length > 24 || !NICKNAME_RE.test(nickname)) {
    return "Rumuz 2-24 karakter olmalı; harf, rakam, boşluk, nokta, tire ve alt çizgi kullanılabilir.";
  }
  return null;
}

export function validateFullName(value: string) {
  if (!FULL_NAME_RE.test(value.trim()) || !value.trim().includes(" ")) {
    return "Lütfen isim ve soyisminizi girin.";
  }
  return null;
}

/** Optional name part: empty is allowed, otherwise at least two letters. */
export function validateNamePart(value: string, label: string) {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (!NAME_PART_RE.test(trimmed)) return `${label} en az 2 karakter olmalı ve yalnızca harf içermelidir.`;
  return null;
}

export function validateEmail(value: string) {
  const email = value.trim();
  if (!email) return "E-posta adresi girin.";
  if (email.length > 254 || !EMAIL_RE.test(email)) return "Geçerli bir e-posta adresi girin.";
  return null;
}

/** Optional Turkish ID number: empty is allowed, otherwise 11 digits with checksum. */
export function validateTcKimlikNo(value: string) {
  const digits = value.replace(/\s/g, "");
  if (!digits) return null;
  if (!/^[1-9]\d{10}$/.test(digits)) return "TC Kimlik No 11 haneli olmalıdır.";
  const nums = digits.split("").map(Number);
  const oddSum = nums[0] + nums[2] + nums[4] + nums[6] + nums[8];
  const evenSum = nums[1] + nums[3] + nums[5] + nums[7];
  const tenth = ((oddSum * 7 - evenSum) % 10 + 10) % 10;
  const firstTenSum = nums.slice(0, 10).reduce((sum, digit) => sum + digit, 0);
  if (nums[9] !== tenth || nums[10] !== firstTenSum % 10) return "Geçerli bir TC Kimlik No girin (11 haneli).";
  return null;
}

/** Parses gg.aa.yyyy (or gg/aa/yyyy) into YYYY-MM-DD; null when invalid or in the future. */
export function parseBirthDate(value: string) {
  const match = value.trim().match(/^(\d{2})[./](\d{2})[./](\d{4})$/);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (year < 1900) return null;
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day ||
    parsed.getTime() > Date.now()
  ) {
    return null;
  }
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function validateBirthDate(value: string) {
  if (!value.trim()) return null;
  if (!parseBirthDate(value)) return "Doğum tarihini gg.aa.yyyy biçiminde girin.";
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

/** Turkish mobile number (+90 5XX XXX XX XX) as 05XXXXXXXXX, or null when invalid. */
export function normalizeTrMobile(value: string) {
  if (!/^[\d\s()+-]+$/.test(value)) return null;
  let digits = value.replace(/\D/g, "");
  if (digits.length > 10 && digits.startsWith("90")) digits = digits.slice(2);
  if (digits.startsWith("0")) digits = digits.slice(1);
  return /^5\d{9}$/.test(digits) ? `0${digits}` : null;
}
