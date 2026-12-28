// Generated avatars: the DiceBear styles /api/avatar can draw, and the URL
// that names one avatar. Client-safe (no style definitions in here); the
// server renders them in render.ts.

// The styles bundled in /api/avatar. Switching between them is data
// (theme.avatarStyle); adding a NEW one needs a definition in render.ts.
// The names are the ones stored in theme.avatarStyle, so they stay as they
// are ("pixelArt" maps to DiceBear's "pixel-art").
export const AVATAR_STYLES = [
  "adventurer",
  "avataaars",
  "bottts",
  "lorelei",
  "micah",
  "notionists",
  "pixelArt",
  "thumbs",
] as const;

export type AvatarStyle = (typeof AVATAR_STYLES)[number];

export const DEFAULT_AVATAR_STYLE: AvatarStyle = "adventurer";

export function isAvatarStyle(value: unknown): value is AvatarStyle {
  return typeof value === "string" && (AVATAR_STYLES as readonly string[]).includes(value);
}

// Part of every avatar URL. Raise it whenever the same seed and style can
// give a different picture (a DiceBear major, a changed option): the answer
// is cached as immutable for a year, so without a new URL a browser would
// keep its old figures next to new ones. "10" = drawn with DiceBear 10 (the
// 10 LTS line); render.test.ts checks that it starts with the installed major.
export const AVATAR_RENDER_VERSION = "10";

/**
 * The URL of one generated avatar. Seed, style and render version are all in
 * it, so the answer depends on the URL alone and can be cached for good: a
 * new style or a new DiceBear gives a new URL, and every view switches at
 * the same time.
 */
export function avatarUrl(seed: string, style: string): string {
  const params = new URLSearchParams({
    seed: seed || "default",
    style: isAvatarStyle(style) ? style : DEFAULT_AVATAR_STYLE,
    v: AVATAR_RENDER_VERSION,
  });
  return `/api/avatar?${params.toString()}`;
}
