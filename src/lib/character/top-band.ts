import type { TranslationKey } from "@/lib/i18n";

export function hpFill(pct: number): string {
  if (pct >= 60) return "var(--cs-hp)";
  if (pct >= 30) return "var(--cs-warn)";
  return "var(--cs-danger)";
}
export function counterColor(v: number): string {
  if (v <= 2) return "var(--cs-ok)";
  if (v <= 4) return "var(--cs-warn)";
  return "var(--cs-danger)";
}
export function worthinessColor(v: number): string {
  if (v >= 7) return "var(--cs-ok)";
  if (v >= 3) return "var(--cs-warn)";
  if (v >= 0) return "var(--color-text-muted)";
  if (v >= -5) return "var(--cs-caution)";
  return "var(--cs-danger)";
}
export function worthinessDescKey(v: number): TranslationKey {
  if (v === 10) return "overview.worthiness.10";
  if (v >= 9) return "overview.worthiness.9";
  if (v >= 7) return "overview.worthiness.7";
  if (v >= 5) return "overview.worthiness.5";
  if (v >= 3) return "overview.worthiness.3";
  if (v >= 1) return "overview.worthiness.1";
  if (v === 0) return "overview.worthiness.0";
  if (v >= -2) return "overview.worthiness.-2";
  if (v >= -5) return "overview.worthiness.-5";
  if (v >= -8) return "overview.worthiness.-8";
  return "overview.worthiness.-10";
}

/** Worthiness one step down or up, held within its range (the rules block's). */
export function stepWorthiness(v: number, dir: 1 | -1, range: { min: number; max: number }): number {
  return dir === -1
    ? Math.min(range.max, Math.max(range.min, v - 1))
    : Math.max(range.min, Math.min(range.max, v + 1));
}

/** How the band shows a food value: the die ("D6"), or null for 0, which is "not set". */
export function foodDieLabel(v: number): string | null {
  return v > 0 ? `D${v}` : null;
}

/**
 * The food values the band's select offers: the rules' values, plus a stored
 * value outside them so the select still shows what the character has.
 */
export function foodOptions(values: readonly number[], current: number): number[] {
  const set = new Set(values);
  set.add(current);
  return [...set].sort((a, b) => a - b);
}

/** Worthiness as the sheet writes it: "+3", "0", "-2". */
export function worthinessText(v: number): string | number {
  return v > 0 ? `+${v}` : v;
}

/** How many of the three build steps (race and class, attributes, abilities) are locked. */
export function lockedStepCount(locks: readonly boolean[]): number {
  return locks.filter(Boolean).length;
}

/**
 * Open the progression drawer by default when there's something to act on
 * (unspent XP, or steps still to lock), so XP handling isn't hidden exactly
 * when it matters. Fully-locked characters with no spare XP start collapsed.
 */
export function ladderStartsOpen(xp: number, xpSpent: number, locks: readonly boolean[]): boolean {
  return xp - xpSpent > 0 || lockedStepCount(locks) < 3;
}
