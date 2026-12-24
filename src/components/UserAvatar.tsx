import { normalizeAvatar, type UserAvatar } from "@/lib/avatars";

function BayPortrait() {
  return (
    <svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden focusable="false">
      <rect width="64" height="64" fill="#171306" />
      <circle cx="32" cy="32" r="31" fill="#231c0c" />
      <path d="M10 64c1-11 8-17 17-19l5 5 5-5c9 2 16 8 17 19H10Z" fill="#1d2a45" />
      <path d="M26 44l6 7 6-7-2-2h-8l-2 2Z" fill="#f3eee0" />
      <path d="M32 51l-3-5 3-4 3 4-3 5Z" fill="#d4af37" />
      <rect x="28" y="34" width="8" height="10" rx="3.5" fill="#d4936a" />
      <circle cx="18.5" cy="29.5" r="3" fill="#dc9b70" />
      <circle cx="45.5" cy="29.5" r="3" fill="#dc9b70" />
      <ellipse cx="32" cy="27.5" rx="13" ry="15" fill="#e8b183" />
      <path
        d="M18.5 25.5c-.5-9.5 5-16.5 13.5-16.5s14 7 13.5 16.5c-1.5-4-3.5-6-6-6.8-2.8 2.6-7.2 4-11.6 4-3.4 0-6.2-.8-8-2.4-1.2 1.2-1.7 3-1.4 5.2Z"
        fill="#2c1d13"
      />
      <path d="M21 30.5c1.5 6.5 5.4 11 11 11s9.5-4.5 11-11c-2 4.8-5.2 6-11 6s-9-1.2-11-6Z" fill="#3d2a1c" opacity=".55" />
      <path d="M24 25.5c2-1 4-1 6-.3M34 25.2c2-.7 4-.7 6 .3" stroke="#2c1d13" strokeWidth="1.6" strokeLinecap="round" fill="none" />
      <circle cx="27" cy="28.6" r="1.5" fill="#24170f" />
      <circle cx="37" cy="28.6" r="1.5" fill="#24170f" />
      <path d="M32 29.6v4.4l-2 1" stroke="#b97a52" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <path d="M27.6 37.2c2.8 1.7 6 1.7 8.8 0" stroke="#8d4b3a" strokeWidth="1.6" strokeLinecap="round" fill="none" />
    </svg>
  );
}

function BayanPortrait() {
  return (
    <svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden focusable="false">
      <rect width="64" height="64" fill="#171306" />
      <circle cx="32" cy="32" r="31" fill="#231c0c" />
      <path d="M15 30c0-11 7-20 17-20s17 9 17 20c0 9 3 17 1 27-4 5-10 7-18 7s-14-2-18-7c-2-10 1-18 1-27Z" fill="#40251a" />
      <path d="M10 64c1-10 8-16 17-18l5 4 5-4c9 2 16 8 17 18H10Z" fill="#7a1f3d" />
      <path d="M27 43l5 5 5-5-1.5-4h-7L27 43Z" fill="#f0c49f" />
      <path d="M25 45c2.5 2 4.8 3 7 3s4.5-1 7-3" stroke="#d4af37" strokeWidth="1.8" strokeLinecap="round" fill="none" />
      <rect x="28" y="34" width="8" height="10" rx="3.5" fill="#e2ad86" />
      <ellipse cx="32" cy="27" rx="12.5" ry="15" fill="#f2c49f" />
      <path
        d="M19 27.5c-.5-10 5.5-18 13.5-18 8.5 0 14 8 13 18-1-5-3-8-5-9.2-2.5 4-7 6-13 6-3 0-5.4-.5-7-1.5-1 1-1.5 2.6-1.5 4.7Z"
        fill="#4a2a1c"
      />
      <path d="M19 28c-2 4-1 10 1 15 1-6 1-11 0-15ZM45 28c2 4 1 10-1 15-1-6-1-11 0-15Z" fill="#4a2a1c" />
      <circle cx="19" cy="34.5" r="1.7" fill="#d4af37" />
      <circle cx="45" cy="34.5" r="1.7" fill="#d4af37" />
      <path d="M24 25.2c2-.9 4-.9 6-.2M34 25c2-.7 4-.7 6 .2" stroke="#4a2a1c" strokeWidth="1.5" strokeLinecap="round" fill="none" />
      <circle cx="27" cy="28.3" r="1.45" fill="#2a1a12" />
      <circle cx="37" cy="28.3" r="1.45" fill="#2a1a12" />
      <path d="M32 29.3v4l-1.6.9" stroke="#c0835a" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <path d="M27.8 36.6c1.4-.9 2.8-1.2 4.2-1.2s2.8.3 4.2 1.2c-1.4 1.6-2.8 2.3-4.2 2.3s-2.8-.7-4.2-2.3Z" fill="#b04a5a" />
    </svg>
  );
}

export function UserAvatar({
  avatar,
  size = 28,
  className = "",
}: {
  avatar?: string | null;
  size?: number;
  className?: string;
}) {
  const kind: UserAvatar = normalizeAvatar(avatar);
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-gold/50 bg-[#171306] ${className}`}
      style={{ width: size, height: size }}
      aria-hidden
    >
      {kind === "bayan" ? <BayanPortrait /> : <BayPortrait />}
    </span>
  );
}
