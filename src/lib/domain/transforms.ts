// ─── Transforms - sourced from the active game system ───
//
// Class transform definitions (e.g. Druid wildshape) now live
// in src/systems/<system>/transforms.json. Same public API.

import { liveRecord } from "@/systems/runtime";
import { CLASSES } from "@/lib/domain/classes";
import { ATTRIBUTE_NAMES, attributeFieldId } from "@/lib/domain/attributes";
import type {
  TransformAttack,
  TransformDefinition,
  TransformForm } from "@/systems/types";

export type {
  TransformAttack,
  TransformForm,
  TransformDefinition,
} from "@/systems/types";

export const TRANSFORMS: Readonly<Record<string, TransformDefinition>> =
  liveRecord((s) => s.transforms);

/**
 * The class's transforms, or undefined when the class has none or no longer
 * exists in the game system (renamed or removed in the editor): a missing class
 * shows no abilities and no Arcana, and no forms either.
 */
export function getTransformsForClass(
  className: string,
): TransformDefinition | undefined {
  if (!CLASSES[className]) return undefined;
  return TRANSFORMS[className];
}

/**
 * The attributes a form sets, in the system's order, read through their field
 * ids ("strength_value"). The form card showed STR and DEX by fixed field id;
 * with the names from the data a renamed attribute follows.
 */
export function formAttributeValues(form: TransformForm): { name: string; value: number }[] {
  return ATTRIBUTE_NAMES.flatMap((name) => {
    const id = attributeFieldId(name);
    return Object.hasOwn(form.attributes, id) ? [{ name, value: form.attributes[id] }] : [];
  });
}

/**
 * The HP and max HP a revert writes back: those saved when the character
 * transformed (the current ones when none were saved), with HP stopped at the
 * restored max (0 is no max yet). A save may not store HP above its max
 * (aboveMax), and a revert is one save.
 */
export function revertedHp(
  original: Readonly<Record<string, unknown>>,
  current: { readonly hp: number; readonly maxHp: number },
): { hp: number; maxHp: number } {
  const hp = typeof original.hp === "number" ? original.hp : current.hp;
  const maxHp = typeof original.maxHp === "number" ? original.maxHp : current.maxHp;
  return { hp: maxHp > 0 ? Math.min(hp, maxHp) : hp, maxHp };
}
