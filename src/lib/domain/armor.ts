// ─── Armor - sourced from the active game system ────────
//
// AC system (D20-based): Total AC = baseAc + sum of all armor
// slot AC. Armor/shield/body-part data now lives in
// src/systems/<system>/armor.json. Same public API as before.

import { liveArray, getSystem } from "@/systems/runtime";
import type { ArmorData, ShieldData } from "@/systems/types";

export type { ArmorData, ShieldData } from "@/systems/types";

export type BodyPart =
  | "head"
  | "shoulders"
  | "chest"
  | "hands"
  | "legs"
  | "feet";
export const ARMOR: readonly ArmorData[] = liveArray((s) => s.armor.armor);
export const SHIELDS: readonly ShieldData[] = liveArray((s) => s.armor.shields);
// Base AC is read LIVE from the active system (DB-backed) so it can be tuned in
// /system-admin without a rebuild.
export const getBaseAc = (): number => getSystem().armor.baseAc;
export const BODY_PARTS: readonly BodyPart[] = liveArray(
  (s) => s.armor.bodyParts,
) as readonly BodyPart[];

// ─── Helpers ────────────────────────────────────────────

/** A body part of the active system (a stored bodypart is free text). */
export function isBodyPart(v: string): v is BodyPart {
  return (BODY_PARTS as readonly string[]).includes(v);
}

export function getArmorBySlot(slot: BodyPart): ArmorData[] {
  return ARMOR.filter((a) => a.bodypart === slot);
}

/** Total AC = live base AC + the AC of every INTACT piece (broken pieces, hp<=0,
 *  contribute nothing). Single source for the sheet's AC, shown in the equipment
 *  section and the top band alike. */
export function computeTotalAc(
  equippedArmor: readonly { ac: number; hp: number }[],
): number {
  let ac = getBaseAc();
  for (const piece of equippedArmor) {
    if (piece.hp > 0) ac += piece.ac;
  }
  return ac;
}

/** A skill an armor disadvantage can name, and the token the data writes for it. */
export interface PenaltySkill {
  /** The skill's `abbr` in the game data ("Stl"), otherwise its name. */
  token: string;
  skill: string;
}

/**
 * Every skill of the system with the token a disadvantage writes for it
 * ("-1 Stl"), in the system's order. Read from the attributes kind: the
 * five abbreviations used to be a list in the editor's code.
 */
export function penaltySkills(): PenaltySkill[] {
  const { skillNames, skills } = getSystem().attributes;
  return skillNames
    .filter((n) => Object.hasOwn(skills, n))
    .map((n) => ({ token: skills[n].abbr?.trim() || n, skill: n }));
}

/** The skill a disadvantage token names, by its abbr or its own name, or undefined. */
export function penaltySkill(token: string): string | undefined {
  const t = token.trim();
  return penaltySkills().find((p) => p.token === t || p.skill === t)?.skill;
}

/** Aggregate disadvantage penalties from equipped armor + shield into skill -> total penalty. */
export function aggregateDisadvantages(
  equippedArmor: readonly { hp: number; disadvantage: string | null }[],
  equippedShield: { hp: number; disadvantage: string | null } | null,
): Record<string, number> {
  const penalties: Record<string, number> = {};

  const sources = [
    ...equippedArmor.filter((a) => a.hp > 0),
    ...(equippedShield && equippedShield.hp > 0 ? [equippedShield] : []),
  ];

  for (const source of sources) {
    if (!source.disadvantage) continue;
    for (const part of source.disadvantage.split(",")) {
      const match = part.trim().match(/^(-\d+)\s+(.+)$/);
      if (match) {
        const value = parseInt(match[1]);
        const skill = match[2];
        penalties[skill] = (penalties[skill] ?? 0) + value;
      }
    }
  }

  return penalties;
}
