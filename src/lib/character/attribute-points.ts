import { creationStatValue } from "@/lib/domain/attributes";
import type { EquipmentBonusItem } from "@/lib/domain/bonus-calc";

/** The two stat maps on the sheet. */
export type StatMap = "attributes" | "skills";

/** Points added in XP spend mode, per stat, not yet bought. */
export type Deltas = Record<StatMap, Record<string, number>>;

export const NO_DELTAS: Deltas = { attributes: {}, skills: {} };

/** "+1" / "−2" - källuppdelningen ska kunna visa negativa bonusar också. */
export function fmtSigned(v: number): string {
  return v > 0 ? `+${v}` : `${v}`;
}

/** The mark an equipment bonus gets in the source breakdown. */
export function equipmentIcon(kind: EquipmentBonusItem["kind"]): string {
  return kind === "weapon" ? "⚔" : kind === "misc" ? "💍" : "🛡";
}

function sum(values: Record<string, number>): number {
  return Object.values(values).reduce((s, v) => s + (v || 0), 0);
}

/** The creation points the stats hold now, attributes and skills together. */
export function creationPointsUsed(attributes: Record<string, number>, skills: Record<string, number>): number {
  return sum(attributes) + sum(skills);
}

/** How many points the spend mode has added so far. */
export function deltaPoints(deltas: Deltas): number {
  return sum(deltas.attributes) + sum(deltas.skills);
}

/**
 * The value a stat moves to while the character is built, or null when the
 * cap or the points left stop it.
 */
export function creationStep(current: number, target: number, cap: number, pointsLeft: number): number | null {
  const next = creationStatValue(current, target, cap);
  if (next === null || (next > current && pointsLeft < next - current)) return null;
  return next;
}

/** One more or one less point on a stat in spend mode; never below 0 and never past what the XP buys. */
export function bumpDelta(
  prev: Deltas,
  map: StatMap,
  name: string,
  dir: 1 | -1,
  pointsAdded: number,
  xpPointsAvailable: number,
): Deltas {
  const cur = prev[map][name] ?? 0;
  if (dir === 1 && pointsAdded >= xpPointsAvailable) return prev;
  const next = Math.max(0, cur + dir);
  return { ...prev, [map]: { ...prev[map], [name]: next } };
}

export interface StepState {
  dm: boolean;
  dmPending: boolean;
  spendMode: boolean;
  locked: boolean;
  /** The stat with this spend mode's points on it. */
  value: number;
  /** The points this spend mode has put on the stat. */
  delta: number;
  cap: number;
  /** How high spending XP raises a stat (the rules block's). */
  xpCap: number;
  pointsLeft: number;
  pointsAdded: number;
  xpPointsAvailable: number;
}

/** Whether the stat's "-" and "+" are off: for the DM, in spend mode, or while the character is built. */
export function stepDisabled(s: StepState): { minus: boolean; plus: boolean } {
  const minus = s.dm
    ? s.dmPending || s.value <= 0
    : s.spendMode
      ? s.delta <= 0
      : s.locked || s.value <= 0;
  const plus = s.dm
    ? s.dmPending
    : s.spendMode
      ? s.pointsAdded >= s.xpPointsAvailable || s.value >= s.xpCap
      : s.locked || s.value >= s.cap || s.pointsLeft <= 0;
  return { minus, plus };
}
