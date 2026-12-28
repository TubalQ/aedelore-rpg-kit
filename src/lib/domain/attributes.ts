// ─── Attributes & Skills - sourced from the active system ─
//
// Attribute/skill definitions now live in
// src/systems/<system>/attributes.json. Character data keys
// off display NAMES (z.record(z.enum(ATTRIBUTE_NAMES/SKILL_NAMES))),
// NOT field ids - so swapping systems needs no data migration.
//
// BONUS_NAME_TO_FIELD_ID (display name → field id) was hardcoded;
// it is now DERIVED from the data via the convention
// `${attr}_value` / `${parentAttr}_${skill}` (slug = lowercase,
// spaces → underscores). This produces byte-identical output
// for Aedelore (verified) and stays correct for any system.

import { getSystem, liveArray, liveRecord } from "@/systems/runtime";
import type { AttributeData, SkillData, AttributesDefinition, BonusList } from "@/systems/types";
import { readBonuses } from "./rule-bonuses";

export type { AttributeData, SkillData } from "@/systems/types";

// Names are data now → string rather than a literal union.
export type Attribute = string;
export type Skill = string;

// Attribute/skill NAMES + definitions are read LIVE from the active system
// (DB-backed) so an admin can add/edit them in /system-admin without a rebuild.
// Consumers keep importing the same constants; the proxies follow live edits.
// (Renaming an existing attribute is NOT supported from the UI - it would need a
// persisted-data migration; see the plan. Adding/editing is safe.)
export const ATTRIBUTE_NAMES: readonly string[] = liveArray((s) => s.attributes.attributeNames);
export const ATTRIBUTES: Readonly<Record<string, AttributeData>> = liveRecord((s) => s.attributes.attributes);
export const SKILL_NAMES: readonly string[] = liveArray((s) => s.attributes.skillNames);
export const SKILLS: Readonly<Record<string, SkillData>> = liveRecord((s) => s.attributes.skills);

// Rules scalars are read LIVE from the active system (DB-backed) so an admin can
// tune them in /system-admin without a rebuild. The attributes kind's schema
// requires all three, and a row it refuses reads the seed's (src/systems/load.ts).
export const getFreePointsTotal = (): number => getSystem().attributes.freePointsTotal;
export const getMaxPointsPerField = (): number => getSystem().attributes.maxPointsPerField;
export const getXpPerPoint = (): number => getSystem().attributes.xpPerPoint;

// ---------------------------------------------------------------------------
// Field-id derivation (display name ↔ DOM/DB field identifier)
// ---------------------------------------------------------------------------

const slug = (s: string): string => s.toLowerCase().replace(/ /g, "_");
/** The field id of an attribute, as transform forms key it: "Sleight of Hand" is "sleight_of_hand_value". */
export const attributeFieldId = (a: string): string => `${slug(a)}_value`;
/** The field id of a skill under its attribute: "strength_raw_power". */
export const skillFieldId = (a: string, sk: string): string =>
  `${slug(a)}_${slug(sk)}`;

function deriveBonusMap(a: AttributesDefinition): Record<string, string> {
  const m: Record<string, string> = {};
  for (const n of a.attributeNames) {
    m[n] = attributeFieldId(n);
    for (const sk of a.attributes[n].skills) m[sk] = skillFieldId(n, sk);
  }
  // The "Agility" alias for dexterity_value that stood here is gone. No
  // seed or code used it, and a name that is not in the data matches nothing.
  return m;
}

// BONUS_NAME_TO_FIELD_ID is DERIVED from the live attribute/skill definitions (a
// live proxy over the active system) so it recomputes when they are edited.
// Maps display names (from bonus strings like "+1 Strength") to field ids.
export const BONUS_NAME_TO_FIELD_ID: Readonly<Record<string, string>> = liveRecord((s) =>
  deriveBonusMap(s.attributes),
);

// ---------------------------------------------------------------------------
// Helper functions
// ---------------------------------------------------------------------------

/**
 * The short form of an attribute for narrow columns (the party overview, the
 * transform form cards):
 * its `abbr` in the game data ("FoW"), otherwise its first three letters.
 */
export function attributeAbbr(name: string): string {
  const abbr = ATTRIBUTES[name]?.abbr?.trim();
  return abbr || name.slice(0, 3);
}

export function getSkillAttribute(skill: string): Attribute {
  return SKILLS[skill].attribute;
}

export function getSkillsForAttribute(attribute: string): readonly string[] {
  return ATTRIBUTES[attribute].skills;
}

/**
 * The value a stat gets when the player moves it while building the
 * character (step unlocked), or null when the move is not allowed. The cap
 * (maxPointsPerField) stops raising; lowering always goes one point down from
 * where the stat is, also when XP has taken it past the cap ("-" on 5 gave 3).
 */
export function creationStatValue(current: number, target: number, cap: number): number | null {
  if (target > current) return target > cap ? null : target;
  return Math.max(0, target);
}

/**
 * The attributes a weapon's `ability` names: "Strength" is one, and
 * "Strength/Dexterity" (finesse) is several, of which the best counts.
 * "" names none.
 */
export function abilityAttributes(ability: string): string[] {
  return ability
    .split("/")
    .map((a) => a.trim())
    .filter(Boolean);
}

/** True when every attribute an `ability` names is one of the system's attributes ("" names none and is known). */
export function isKnownAbility(ability: string): boolean {
  return abilityAttributes(ability).every((a) => ATTRIBUTE_NAMES.includes(a));
}

/** Calculate the modifier for an attribute value. In Aedelore, modifier = ceil(value / 2). */
export function getModifier(value: number): number {
  return Math.ceil(value / 2);
}

/**
 * Bonuses ("+1 Strength", "+2 Athletics", or the structured form) as attribute
 * and skill bonus maps. A bonus to a name that is neither counts for nothing.
 */
export function parseBonuses(list: BonusList): {
  attributes: Record<string, number>;
  skills: Record<string, number>;
} {
  const attributes: Record<string, number> = {};
  const skills: Record<string, number> = {};

  for (const { stat: name, value } of readBonuses(list).bonuses) {
    if ((ATTRIBUTE_NAMES as readonly string[]).includes(name)) {
      attributes[name] = (attributes[name] ?? 0) + value;
    } else if ((SKILL_NAMES as readonly string[]).includes(name)) {
      skills[name] = (skills[name] ?? 0) + value;
    }
  }

  return { attributes, skills };
}
