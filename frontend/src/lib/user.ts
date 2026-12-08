import type { UserPublic } from '@/api/types';

/** Name to show for a user: full name when set, otherwise the username. */
export function displayName(
  user: Pick<UserPublic, 'username' | 'full_name'> | null | undefined,
): string {
  if (!user) return '';
  return user.full_name?.trim() || user.username;
}

/** One or two uppercase initials for avatars. Works for Latin and Cyrillic names. */
export function initials(name: string): string {
  const parts = name
    .trim()
    .split(/[\s._-]+/)
    .filter(Boolean);
  const first = parts[0]?.[0] ?? '?';
  const second = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return (first + second).toUpperCase();
}

const AVATAR_HUES = [262, 210, 168, 140, 28, 350, 300, 190, 45, 232];

/** Stable avatar colours for a seed (user id or username). AA contrast for white text. */
export function avatarColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  const hue = AVATAR_HUES[Math.abs(hash) % AVATAR_HUES.length] ?? 262;
  return `hsl(${hue} 52% 40%)`;
}
