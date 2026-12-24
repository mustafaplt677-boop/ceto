export const USER_AVATARS = ["bay", "bayan"] as const;
export type UserAvatar = (typeof USER_AVATARS)[number];

export const AVATAR_OPTIONS: { key: UserAvatar; label: string; description: string }[] = [
  { key: "bay", label: "Bay", description: "Erkek karakter avatarı" },
  { key: "bayan", label: "Bayan", description: "Kadın karakter avatarı" },
];

export function normalizeAvatar(value: unknown): UserAvatar {
  return value === "bayan" ? "bayan" : "bay";
}

export function cleanNickname(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || null;
}

/** Nickname when set, otherwise the account username. */
export function displayName(nickname: string | null | undefined, username: string) {
  const clean = typeof nickname === "string" ? nickname.trim() : "";
  return clean || username;
}
