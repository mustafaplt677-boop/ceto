const TIME_ZONE = "Europe/Istanbul";

const numberFormat = new Intl.NumberFormat("tr-TR");

const dateTimeFormat = new Intl.DateTimeFormat("tr-TR", {
  timeZone: TIME_ZONE,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

const dateTimeSecondsFormat = new Intl.DateTimeFormat("tr-TR", {
  timeZone: TIME_ZONE,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

const dayFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function formatNumber(value: number) {
  return numberFormat.format(value);
}

export function formatSigned(value: number) {
  return value > 0 ? `+${numberFormat.format(value)}` : numberFormat.format(value);
}

export function formatDateTime(value: string | number | Date | null | undefined, seconds = false) {
  if (value === null || value === undefined) return "—";
  return (seconds ? dateTimeSecondsFormat : dateTimeFormat).format(new Date(value));
}

/** YYYY-MM-DD in Turkey time. */
export function istanbulDay(date: Date) {
  return dayFormat.format(date);
}

export function formatPhone(phone: string) {
  const match = phone.match(/^0(\d{3})(\d{3})(\d{2})(\d{2})$/);
  return match ? `0 (${match[1]}) ${match[2]} ${match[3]} ${match[4]}` : phone;
}

/** "mustafa" -> "mu***a"; short usernames keep only the first letter visible. */
export function maskUsername(username: string) {
  const chars = Array.from(username.trim());
  if (chars.length === 0) return "***";
  if (chars.length <= 2) return `${chars[0]}${"*".repeat(chars.length - 1)}`;
  if (chars.length === 3) return `${chars[0]}${"*".repeat(2)}`;
  return `${chars.slice(0, 2).join("")}${"*".repeat(chars.length - 3)}${chars[chars.length - 1]}`;
}

/** Formats a YYYY-MM-DD date value as DD.MM.YYYY. */
export function formatBirthDate(value: string | null | undefined) {
  if (!value) return "—";
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[3]}.${match[2]}.${match[1]}` : value;
}
