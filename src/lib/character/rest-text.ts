// How a rest's changes read on the sheet: in the confirmation before
// the rest (the HP roll still to come) and in the toast after it (with the
// roll).

import type { TranslationKey } from "@/lib/i18n";
import type { CharacterData } from "@/lib/schemas/character";
import type { RestChange, RestField, RestKind } from "@/lib/domain/rest";
import { stealSpentAt } from "@/lib/domain/steal";

type T = (key: TranslationKey, vars?: Record<string, string | number>) => string;

const FIELD_LABELS: Record<RestField, TranslationKey> = {
  hp: "overview.hp",
  arcana: "overview.arcana",
  weakened: "overview.weakened",
  willpower: "overview.willpower",
  charges: "transforms.charges",
};

export const REST_LABELS: Record<RestKind, TranslationKey> = { short: "rest.short", long: "rest.long" };

/** One change as a line: "HP 7 → 11 (1D6: 4)", or in a preview "HP 7 → 7 + 1D6 (max 14)". */
export function restChangeLine(c: RestChange, t: T): string {
  const label = t(FIELD_LABELS[c.field]);
  if (c.to === null) return t("rest.lineRoll", { label, from: c.from, dice: c.dice ?? "", max: c.max ?? c.from });
  if (c.rolled !== undefined) return t("rest.lineRolled", { label, from: c.from, to: c.to, dice: c.dice ?? "", rolled: c.rolled });
  return t("rest.line", { label, from: c.from, to: c.to });
}

/**
 * The toast after a rest: what it gave, or that there was nothing to give
 * back. `stealReset`: the rest also gave back a spent try at stealing,
 * which the rules block's changes do not list.
 */
export function restSummary(kind: RestKind, changes: readonly RestChange[], t: T, stealReset = false): string {
  const rest = t(REST_LABELS[kind]);
  const lines = changes.map((c) => restChangeLine(c, t));
  if (stealReset) lines.push(t("rest.stealResetLine"));
  if (lines.length === 0) return t("rest.nothing", { rest });
  return t("rest.done", { rest, changes: lines.join(", ") });
}

/**
 * Whether the rest gives back a spent try at stealing: a long rest does,
 * besides what the rules block gives. A bag whose time (`minutes`) ran out at
 * `nowMs` is a spent try too, written so or not.
 */
export function restResetsStealTry(data: Pick<CharacterData, "stealing">, kind: RestKind, minutes: number, nowMs: number): boolean {
  return kind === "long" && stealSpentAt(data.stealing, minutes, nowMs);
}
