import type { Locale } from "@/lib/schemas/preferences";
import { CodedHttpError } from "@/lib/api/http-error";
import { dataOf } from "@/lib/character/raw-data";
import { aboveMax, ruleViolation, type AboveMax, type RulesDefinition } from "@/lib/domain/rules";
import { potionViolation, type PotionViolation, type PotionsDefinition } from "@/lib/domain/potions";
import { tClass } from "@/lib/i18n/game-terms";

/**
 * Refuses a character data patch with a value outside the rules block, as a
 * 400 that names the field in `params.field` (like invalidDataField), so the
 * sheet's autosave drops only that field and saves the rest. Nothing of the
 * request is saved.
 */
export function assertWithinRules(patch: Readonly<Record<string, unknown>>, rules: RulesDefinition): void {
  const v = ruleViolation(patch, rules);
  if (!v) return;
  if (v.code === "valueOutOfRange") {
    throw new CodedHttpError(400, v.code, { field: v.field, min: v.min, max: v.max }, { field: v.field, min: v.min, max: v.max });
  }
  if (v.code === "valueNotAllowed") {
    throw new CodedHttpError(400, v.code, { field: v.field, values: v.values.join(", ") }, { field: v.field, values: v.values });
  }
  throw new CodedHttpError(400, v.code, { field: v.field, max: v.max }, { field: v.field, max: v.max });
}

/** The classes by their labels in one language, joined for a message. */
function classList(names: readonly string[], locale: Locale): string {
  return names.map((c) => tClass(c, locale)).join(", ");
}

/**
 * The 400 for a potion count a write may not make: above its cap
 * (potionOverMax), or of a potion the character's class does not have
 * (potionNotForClass). It names the field, so the sheet's autosave drops only
 * the potions.
 */
export function potionError(v: PotionViolation): CodedHttpError {
  // The potion's name, and the classes, in both languages: the page picks the player's (rule 4).
  if (v.reason === "potion_not_for_class") {
    const params = { field: v.field, potion: v.potion, potionSv: v.potionSv, classes: classList(v.classes, "en"), classesSv: classList(v.classes, "sv") };
    return new CodedHttpError(400, "potionNotForClass", params, { field: v.field, classes: v.classes });
  }
  return new CodedHttpError(400, "potionOverMax", { field: v.field, potion: v.potion, potionSv: v.potionSv, max: v.max }, { field: v.field, max: v.max });
}

/**
 * Refuses the data of a new character with a potion count above the
 * potion's cap, or of a potion its class does not have. A save of an
 * existing character is checked against its stored counts in
 * updateCharacter. Nothing of the request is saved.
 */
export function assertPotionsWithin(patch: Readonly<Record<string, unknown>>, potions: PotionsDefinition): void {
  const cls = typeof patch.class === "string" ? patch.class : null;
  const v = potionViolation(dataOf(patch.potions), {}, potions.potions, cls);
  if (v) throw potionError(v);
}

/**
 * The 400 for a value above the max beside it (HP above max HP, arcana above
 * max arcana), or a max set below its value: it names the field the save
 * changed wrongly, so the sheet's autosave drops only it, as with a value
 * outside the rules block.
 */
export function aboveMaxError(v: AboveMax): CodedHttpError {
  if (v.code === "valueAboveMax") {
    return new CodedHttpError(400, v.code, { field: v.field, max: v.max, maxField: v.maxField }, { field: v.field, max: v.max, maxField: v.maxField });
  }
  return new CodedHttpError(400, v.code, { field: v.field, min: v.min, valueField: v.valueField }, { field: v.field, min: v.min, valueField: v.valueField });
}

/**
 * Refuses the data of a new character with HP or arcana above the max it
 * gives (aboveMax). A save of an existing character is checked against its
 * stored max in updateCharacter.
 */
export function assertWithinMax(patch: Readonly<Record<string, unknown>>): void {
  const v = aboveMax(patch, {});
  if (v) throw aboveMaxError(v);
}
