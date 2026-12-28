// ─── The rules block - sourced from the active system ───
//
// Bounds and starting values of the character values the sheet keeps live
// as game data in the `rules` kind, edited in /system-admin.
// The sheet reads them here; the API refuses a character write outside them
// (ruleViolation, src/lib/api/rules-check.ts). Reading a character stays
// tolerant: a stored value outside a bound still shows.

import { getSystem } from "@/systems/runtime";
import type { RulesDefinition } from "@/systems/types";
import type { MergeBounds } from "@/lib/domain/character-patch";
import { getPotions, potionCap, type PotionData } from "@/lib/domain/potions";
import { CAPPED_BY, ENTRY_BOUNDS, KEPT_TOGETHER, MAX_ITEMS, NUMBER_BOUNDS, type MaxItems, type NumberBounds, type RuleRange } from "@/lib/schemas/character-policy";


export type { RulesDefinition } from "@/systems/types";

/** The live rules block (the server loader reads the seed's for a kind without a valid row). */
export function getRules(): RulesDefinition {
  return getSystem().rules;
}

/** The size of a food die as the data writes it ("1D6" is 6), or null for anything else. */
export function foodDieValue(die: string | undefined): number | null {
  const m = /^\s*\d*\s*[dD]\s*(\d{1,4})\s*$/.exec(die ?? "");
  return m ? Number(m[1]) : null;
}

/**
 * The food a new character starts with: the larger of the race's and the
 * class's food die, among the food values the rules allow; 0 ("not set")
 * when neither gives one.
 */
export function startingFood(dice: readonly (string | undefined)[], values: readonly number[]): number {
  const sizes = dice.map(foodDieValue).filter((v): v is number => v !== null && values.includes(v));
  return sizes.length > 0 ? Math.max(...sizes) : 0;
}

/** A character value outside the rules: the field, and what the rules allow. */
export type RuleViolation =
  | { code: "valueOutOfRange"; field: string; min: number; max: number }
  | { code: "valueNotAllowed"; field: string; values: readonly number[] }
  | { code: "tooManyWeapons"; field: string; max: number };

/** A range of the rules block, as the key policy names it (NumberBounds.rule). */
export function ruleRange(rules: RulesDefinition, range: RuleRange): { min: number; max: number } {
  switch (range) {
    case "willpower":
      return { min: rules.willpower.min, max: rules.willpower.max };
    case "bleed":
      return { min: 0, max: rules.bleed.max };
    case "weakened":
      return { min: 0, max: rules.weakened.max };
    case "worthiness":
      return { min: rules.worthiness.min, max: rules.worthiness.max };
    case "coin":
      // The rules' coin cap holds for each coin.
      return { min: 0, max: rules.gold.max };
  }
}

/** The values of the rules block a number may take, as the key policy names them (NumberBounds.allowed). */
function allowedValues(rules: RulesDefinition, allowed: NonNullable<NumberBounds["allowed"]>): readonly number[] {
  switch (allowed) {
    case "food":
      return rules.food.values;
  }
}

/** The count of the rules block a list may hold, as the key policy names it (maxItems). */
function maxItems(rules: RulesDefinition, max: MaxItems): number {
  switch (max) {
    case "weaponSlots":
      return rules.weaponSlots;
  }
}

/** The ranges of the plain number fields, by data key (the key policy's bounds.rule). */
export function numberRanges(rules: RulesDefinition): Readonly<Record<string, { min: number; max: number }>> {
  return Object.fromEntries(NUMBER_BOUNDS.flatMap(([key, bounds]) => (bounds.rule ? [[key, ruleRange(rules, bounds.rule)]] : [])));
}

/** The allowed values of the number fields that take one of a set, by data key (the key policy's bounds.allowed). */
function allowedSets(rules: RulesDefinition): Readonly<Record<string, readonly number[]>> {
  return Object.fromEntries(NUMBER_BOUNDS.flatMap(([key, bounds]) => (bounds.allowed ? [[key, allowedValues(rules, bounds.allowed)]] : [])));
}

/**
 * What a number merged with a change made meanwhile must keep
 * (mergeAgainstBase): the rules' ranges and allowed values, and each potion's cap for the
 * per-key maps whose entries have one (the key policy's entry.cap).
 */
export function mergeBounds(rules: RulesDefinition, potions: readonly PotionData[] = getPotions()): MergeBounds {
  const caps = Object.fromEntries(potions.map((p) => [p.id, potionCap(p)]));
  const entries = Object.fromEntries(Object.entries(ENTRY_BOUNDS).flatMap(([key, entry]) => (entry.cap === "potion" ? [[key, caps]] : [])));
  return { ranges: numberRanges(rules), allowed: allowedSets(rules), entries };
}

/**
 * The first value in a character data patch the rules refuse, or null. Only
 * the keys the patch holds are checked, so a save of other fields is never
 * held up by a stored value outside a bound.
 */
export function ruleViolation(patch: Readonly<Record<string, unknown>>, rules: RulesDefinition): RuleViolation | null {
  for (const [field, range] of Object.entries(numberRanges(rules))) {
    const v = patch[field];
    if (typeof v === "number" && (v < range.min || v > range.max)) return { code: "valueOutOfRange", field, ...range };
  }
  for (const [field, values] of Object.entries(allowedSets(rules))) {
    const v = patch[field];
    if (typeof v === "number" && !values.includes(v)) return { code: "valueNotAllowed", field, values };
  }
  for (const [field, slots] of MAX_ITEMS) {
    const list = patch[field];
    if (Array.isArray(list) && list.length > maxItems(rules, slots)) {
      return { code: "tooManyWeapons", field, max: maxItems(rules, slots) };
    }
  }
  return null;
}

/**
 * A save that would leave a value above the max beside it in the data (HP
 * above max HP, arcana above max arcana). `field` is the key the refusal
 * names, so the sheet's autosave drops only it: the value when the save
 * raises it past the max, the max when the save lowers (or first sets) it
 * below the value.
 */
export type AboveMax =
  | { code: "valueAboveMax"; field: string; max: number; maxField: string }
  | { code: "maxBelowValue"; field: string; min: number; valueField: string };

const isNumber = (v: unknown): v is number => typeof v === "number";

/**
 * The first value in a character data patch that would be stored above the
 * max it is held to (the key policy's cappedBy: HP at max HP, arcana at max
 * arcana), or null. Value and max are the ones that will be stored: the
 * patch's when it holds them (a transform writes HP and max HP together), else
 * `stored`'s; a max of 0 is no max yet. A value already stored above its max
 * (from before this check) may stay or step down, and its max may rise
 * towards it; a save that raises the value, or lowers or first sets the max
 * below it, is refused.
 */
export function aboveMax(patch: Readonly<Record<string, unknown>>, stored: Readonly<Record<string, unknown>>): AboveMax | null {
  for (const [field, maxField] of Object.entries(CAPPED_BY)) {
    const setsValue = field in patch;
    const setsMax = maxField in patch;
    if (!setsValue && !setsMax) continue;
    const v = setsValue ? patch[field] : stored[field];
    const max = setsMax ? patch[maxField] : stored[maxField];
    if (!isNumber(v) || !isNumber(max) || max <= 0 || v <= max) continue;
    const before = stored[field];
    const oldMax = stored[maxField];
    const valueHolds = !setsValue || (isNumber(before) && v <= before);
    const maxHolds = !setsMax || (isNumber(oldMax) && oldMax > 0 && max >= oldMax);
    if (!valueHolds) return { code: "valueAboveMax", field, max, maxField };
    if (!maxHolds) return { code: "maxBelowValue", field: maxField, min: v, valueField: field };
  }
  return null;
}

/**
 * The patch with each value of a merge group it writes as one (a transform or
 * its revert: the key policy's KEPT_TOGETHER with its `when` key in the patch)
 * stopped at the max it will be stored with. Such a save is never split by a
 * refusal of one of its keys: a revert to HP saved above its max lands at
 * the max, with the rest of the revert.
 */
export function capGroupsAtMax(patch: Readonly<Record<string, unknown>>, stored: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...patch };
  for (const group of KEPT_TOGETHER) {
    if (group.when === undefined || !(group.when in patch)) continue;
    for (const key of group.keys) {
      const maxField = CAPPED_BY[key];
      const v = out[key];
      if (maxField === undefined || !isNumber(v)) continue;
      const max = maxField in patch ? patch[maxField] : stored[maxField];
      if (isNumber(max) && max > 0 && v > max) out[key] = max;
    }
  }
  return out;
}

/**
 * The first attribute or skill that spending XP would raise above the rules'
 * cap, or null. `current` is what the character has now, `deltas` the points
 * to add.
 */
export function overXpCap(
  current: Readonly<Record<string, number | undefined>>,
  deltas: Readonly<Record<string, number | undefined>>,
  cap: number,
): string | null {
  for (const [name, delta] of Object.entries(deltas)) {
    if (typeof delta === "number" && delta > 0 && (current[name] ?? 0) + delta > cap) return name;
  }
  return null;
}
