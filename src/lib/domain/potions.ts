// ─── Potions - sourced from the active game system ───
//
// The potions a character carries are game data (the potions kind,
// edited in /system-admin): name, effect, starting count, per-class starting
// counts, which classes have the potion and how many a character carries at
// most. A character stores only its count per potion id (`potions`); the
// sheet lists them in the Potions section on Sheet I, and a write that raises
// a count above the potion's cap, or of a potion the character's class does
// not have, is refused (potionViolation).

import type { Locale } from "@/lib/schemas/preferences";
import { gameText } from "@/lib/i18n/game-terms";
import { labelIn, potionEffectText } from "@/lib/i18n/game-texts";
import { activeTexts, getSystem } from "@/systems/runtime";
import { POTION_COUNT_MAX } from "@/lib/schemas/character";
import type { CharacterData } from "@/lib/schemas/character";
import type { PotionData } from "@/systems/types";
import { parseDice, rollDice, type DieRoller } from "./dice";
import { isTransformed, type ClassTransforms, type RestChange } from "./rest";

export type { PotionData, PotionsDefinition, PotionUse } from "@/systems/types";

/** The live potions (the server loader reads the seed's for a kind without a valid row). */
export function getPotions(): readonly PotionData[] {
  return getSystem().potions.potions;
}

/** Whether a character of `cls` has the potion: every class, unless the potion names the classes it is for. */
export function potionForClass(potion: PotionData, cls: string | null | undefined): boolean {
  const only = potion.onlyClasses ?? [];
  return only.length === 0 || (!!cls && only.includes(cls));
}

/** What a new character of `cls` starts with of one potion: its class's count, else the potion's start; 0 when the class does not have it. */
export function potionStart(potion: PotionData, cls: string | null | undefined): number {
  if (!potionForClass(potion, cls)) return 0;
  const byClass = cls ? potion.classStart?.find((c) => c.class === cls) : undefined;
  return byClass ? byClass.count : potion.start;
}

/** The starting counts of a new character of `cls`, by potion id. A potion the class does not have is left out. */
export function startingPotions(cls: string | null | undefined, list: readonly PotionData[] = getPotions()): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of list) {
    if (potionForClass(p, cls)) out[p.id] = potionStart(p, cls);
  }
  return out;
}

/**
 * The potions the sheet lists for a character: those its class has, and any
 * other it holds some of (a class changed since, or the DM gave one), so a
 * stored count always shows. A count under an id the game no longer lists
 * shows last, named by its id, without effect or cap.
 */
export function sheetPotions(
  cls: string | null | undefined,
  counts: Readonly<Record<string, number>>,
  list: readonly PotionData[] = getPotions(),
): PotionData[] {
  const known = new Set(list.map((p) => p.id));
  const listed = list.filter((p) => potionForClass(p, cls) || (counts[p.id] ?? 0) > 0);
  const unknown = Object.entries(counts)
    .filter(([id, n]) => !known.has(id) && n > 0)
    .map(([id]): PotionData => ({ id, name: id, effect: "", start: 0, max: 0 }));
  return [...listed, ...unknown];
}

/** A potion's name in the reader's language: its label, else its name. */
export function potionLabel(potion: Pick<PotionData, "name" | "labelSv" | "labelEn">, locale: Locale): string {
  return labelIn(activeTexts("potions"), potion.name, potion, locale);
}

/** A potion's effect in the reader's language; the English one when there is none in it. */
export function potionEffect(potion: Pick<PotionData, "effect" | "effectSv">, locale: Locale): string {
  return potionEffectText(potion, gameText("potions", locale));
}

/**
 * Why a potion count in a write is refused, with the potion in both
 * languages: it rises above the potion's cap (`max`), or it rises for a
 * character whose class does not have the potion (`classes`: the classes that
 * have it).
 */
export type PotionViolation =
  | { reason: "potion_over_max"; field: "potions"; potion: string; potionSv: string; max: number }
  | { reason: "potion_not_for_class"; field: "potions"; potion: string; potionSv: string; classes: readonly string[] };

/** A potion's cap: its max, and what a count can hold (POTION_COUNT_MAX) when it has none (max 0) or the game no longer lists it. */
export function potionCap(potion: PotionData | undefined): number {
  return potion && potion.max > 0 ? Math.min(potion.max, POTION_COUNT_MAX) : POTION_COUNT_MAX;
}

/**
 * The first count in `next` (counts by potion id) that a write may not make,
 * or null: the one check of the save (updateCharacter, after the merge), a
 * new character (assertPotionsWithin) and the shop (planBuy). Only a count
 * that rises above the character's stored one is checked, so a cap lowered
 * in /system-admin, or a class changed since, never stops a save of the other
 * potions or a step down. A rising count is refused when the potion is not
 * for `cls` (potionForClass; no class has only the potions for every class),
 * the class the write stores, and when it goes above the potion's cap. A
 * potion the game no longer lists is named by its id and is for every class.
 */
export function potionViolation(
  next: Readonly<Record<string, unknown>>,
  stored: Readonly<Record<string, number>>,
  list: readonly PotionData[],
  cls: string | null | undefined,
): PotionViolation | null {
  for (const [id, n] of Object.entries(next)) {
    if (typeof n !== "number" || n <= (stored[id] ?? 0)) continue;
    const potion = list.find((p) => p.id === id);
    const names = { field: "potions", potion: potion ? potionLabel(potion, "en") : id, potionSv: potion ? potionLabel(potion, "sv") : id } as const;
    if (potion && !potionForClass(potion, cls)) return { reason: "potion_not_for_class", ...names, classes: potion.onlyClasses ?? [] };
    const max = potionCap(potion);
    if (n > max) return { reason: "potion_over_max", ...names, max };
  }
  return null;
}

/**
 * Whether a save's potion counts (`sent`, a map that may hold only some
 * potions) keep what is stored: each count it holds is the stored one (none
 * stored is 0), or, with `start` (a new race or class), the new class's
 * starting count (none is 0). In a campaign only the DM changes the counts
 * otherwise.
 */
export function potionCountsKept(
  sent: Readonly<Record<string, number>>,
  stored: Readonly<Record<string, number>>,
  start: Readonly<Record<string, number>> | null,
): boolean {
  return Object.entries(sent).every(([id, n]) => n === (stored[id] ?? 0) || (start !== null && n === (start[id] ?? 0)));
}

/**
 * The counts after a change of race or class: every potion the character
 * holds goes to 0 and the new class's starting counts apply. The potions
 * merge per potion, so the old class's own potion (one the new class does not
 * have) has to be written as 0 to be reset.
 */
export function resetPotions(stored: Readonly<Record<string, number>>, start: Readonly<Record<string, number>>): Record<string, number> {
  return { ...Object.fromEntries(Object.keys(stored).map((id) => [id, 0])), ...start };
}

/** Why a character cannot drink a potion now: none left, down at 0 HP, or in a form of its class. */
export type PotionUseRefusal = "noneLeft" | "down" | "transformed";

export type PotionUseOutcome =
  | { ok: false; refusal: PotionUseRefusal }
  | { ok: true; changes: RestChange[]; patch: Partial<Pick<CharacterData, "potions" | "hp" | "arcana">> & Pick<CharacterData, "potions"> };

type PotionUseData = Pick<CharacterData, "potions" | "hp" | "maxHp" | "arcana" | "maxArcana" | "transformState">;

/** The HP roll of a potion's use (like 1D10), or null for none: empty, or not a roll. */
export function potionHpDice(potion: Pick<PotionData, "use">): string | null {
  const text = potion.use?.hpDice?.trim() ?? "";
  return text !== "" && parseDice(text) ? text : null;
}

/**
 * Why the character cannot drink `potion` now, or null: the sheet greys its
 * Use button by it and the server refuses by it. Bleeding does not stop a
 * drink.
 */
export function potionUseRefusal(data: PotionUseData, potion: Pick<PotionData, "id">, transforms: ClassTransforms): PotionUseRefusal | null {
  if ((data.potions[potion.id] ?? 0) <= 0) return "noneLeft";
  return drinkRefusal(data, transforms);
}

/** Why the character cannot drink any potion now (0 HP, transformed), whatever it holds, or null. */
export function drinkRefusal(data: PotionUseData, transforms: ClassTransforms): Exclude<PotionUseRefusal, "noneLeft"> | null {
  if (data.hp <= 0) return "down";
  if (isTransformed(data, transforms)) return "transformed";
  return null;
}

/**
 * What drinking one `potion` does, worked out on the stored row (the
 * server, with `roll`): one is taken from the count, its HP roll (use.hpDice)
 * is added up to the max HP and its Arcana (use.arcana) up to the max Arcana.
 * Nothing goes above a max, and a value already above its max is not lowered.
 * A potion without `use` (Poison, Antidote and the like) is only taken; its
 * effect text says the rest. The potions map in the patch is the whole map,
 * as stored, with the one count lowered.
 */
export function computeUsePotion(data: PotionUseData, potion: PotionData, transforms: ClassTransforms, roll: DieRoller): PotionUseOutcome {
  const refusal = potionUseRefusal(data, potion, transforms);
  if (refusal) return { ok: false, refusal };
  const changes: RestChange[] = [];
  const patch: Extract<PotionUseOutcome, { ok: true }>["patch"] = { potions: { ...data.potions, [potion.id]: (data.potions[potion.id] ?? 0) - 1 } };

  const dice = potionHpDice(potion);
  const parsed = dice ? parseDice(dice) : null;
  if (dice && parsed && data.hp < data.maxHp) {
    const rolled = rollDice(parsed, roll);
    const to = Math.min(data.maxHp, data.hp + rolled);
    changes.push({ field: "hp", from: data.hp, to, dice, rolled, max: data.maxHp });
    patch.hp = to;
  }

  const arcana = potion.use?.arcana ?? 0;
  if (arcana > 0 && data.maxArcana > 0 && data.arcana < data.maxArcana) {
    const to = Math.min(data.maxArcana, data.arcana + arcana);
    changes.push({ field: "arcana", from: data.arcana, to, max: data.maxArcana });
    patch.arcana = to;
  }

  return { ok: true, changes, patch };
}
