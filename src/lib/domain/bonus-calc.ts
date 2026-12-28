import { withoutDmCopySuffix } from "@/lib/stash/holdings";
import type { CharacterData } from "@/lib/schemas/character";
import { abilityAttributes, parseBonuses, BONUS_NAME_TO_FIELD_ID, getModifier } from "@/lib/domain/attributes";
import { backingDmEquipment } from "@/lib/domain/equipped-bonuses";
import { getWeapon } from "@/lib/domain/weapons";
import { wearCounter } from "@/lib/domain/wear-slots";
import { normalizeStatName } from "@/lib/i18n/game-terms";
import { getTransformsForClass } from "@/lib/domain/transforms";
import { RACES } from "@/lib/domain/races";
import type { Race } from "@/lib/domain/races";
import { CLASSES } from "@/lib/domain/classes";
import type { CharacterClass } from "@/lib/domain/classes";
import { RELIGIONS } from "@/lib/domain/religions";
import type { Religion } from "@/lib/domain/religions";
import { getVoidStages, voidBonusesAt, type VoidStageData } from "@/lib/domain/void-corruption";

export interface EquipmentBonusItem {
  /** Föremålets namn, t.ex. "Flammande svärd". */
  name: string;
  kind: "weapon" | "armor" | "shield" | "misc";
  /** Summerat bonusvärde för just denna stat från detta föremål (kan vara negativt). */
  value: number;
}

export interface BonusSources {
  race: number;
  class: number;
  religion: number;
  /** The Void corruption stages reached so far (cumulative, see voidBonusesAt). */
  void: number;
  equipment: number;
  /** Per-föremål-uppdelning av equipment-summan, för visning i builden. */
  equipmentItems: EquipmentBonusItem[];
  distributed: number;
  total: number;
}

/** Stat bonuses from all currently-equipped weapons, armor and shield, and worn misc items, per item. */
function equipmentBonusItems(name: string, data: CharacterData): EquipmentBonusItem[] {
  const items: EquipmentBonusItem[] = [];
  // An equipped entry is a copy made when it was equipped. DM equipment is read
  // from the campaign stash, so its bonuses are the current ones: when the
  // equipped item matches DM equipment by name, the DM equipment's bonuses win
  // (also when the DM removed them all). A copy with no DM equipment behind it
  // gives nothing: only DM equipment carries stat bonuses, and a copy's own
  // list is whatever its save said.
  //
  // Each piece of DM equipment backs ONE equipped copy. Three weapons
  // given the DM item's name gave its bonuses three times; now the copies past
  // the number the DM handed out count for nothing.
  // A copy equipped with its stash id finds its DM equipment by id, so a
  // rename in the stash keeps the bonuses; older copies match by name.
  type Bonuses = { stat: string; value: number }[];
  type Dm = { bonuses: Bonuses; used: boolean; stashId?: number; misc: boolean; wearSlot?: string };
  const dmByName = new Map<string, Dm[]>();
  const dmById = new Map<number, Dm>();
  for (const e of data.dmEquipment) {
    const entry: Dm = { bonuses: Array.isArray(e.bonuses) ? e.bonuses : [], used: false, stashId: e.stashId, misc: e.type === "misc", wearSlot: e.wearSlot };
    const list = dmByName.get(e.name) ?? [];
    list.push(entry);
    dmByName.set(e.name, list);
    if (e.stashId != null) dmById.set(e.stashId, entry);
  }
  // A worn reference counts only for misc DM equipment: a weapon or armor
  // piece gives its bonuses when it is equipped in its slot, not by being listed.
  // Worn misc items count up to the limit of their sort (the system's
  // wearSlots: e.g. one necklace, two rings), in the order they were put on.
  const fitsSlot = wearCounter();
  const take = (entry: Dm): Bonuses => {
    if (entry.used) return [];
    entry.used = true;
    if (!entry.misc) return entry.bonuses;
    return fitsSlot(entry.wearSlot) ? entry.bonuses : [];
  };
  const resolve = (itemName: string | undefined, stashId: number | undefined, misc: boolean): Bonuses | undefined => {
    if (stashId != null && dmById.has(stashId)) {
      const entry = dmById.get(stashId)!;
      if (entry.misc !== misc) return undefined;
      return take(entry);
    }
    if (!itemName) return undefined;
    const key = dmByName.has(itemName) ? itemName : withoutDmCopySuffix(itemName);
    const list = dmByName.get(key)?.filter((d) => d.misc === misc);
    if (!list || list.length === 0) return undefined;
    const free = list.find((d) => !d.used);
    return free ? take(free) : [];
  };
  const add = (
    itemName: string | undefined,
    kind: EquipmentBonusItem["kind"],
    stashId?: number,
  ) => {
    const eff = resolve(itemName, stashId, kind === "misc");
    if (!eff) return;
    let sum = 0;
    // Normaliserad matchning: äldre bonusar har fritext-statnamn ("styrka",
    // gemener, sv/en-blandat) - redan tilldelade föremål ska också gälla.
    for (const b of eff) if ((normalizeStatName(b.stat) ?? b.stat) === name) sum += b.value;
    if (sum !== 0) items.push({ name: itemName || "?", kind, value: sum });
  };
  for (const w of data.equippedWeapons) add(w.name, "weapon", w.stashId);
  for (const a of data.equippedArmor) add(a.name, "armor", a.stashId);
  if (data.equippedShield) add(data.equippedShield.name, "shield", data.equippedShield.stashId);
  for (const m of data.wornItems) add(m.name, "misc", m.stashId);
  return items;
}

/**
 * The value an active wildshape (or any "replace") form sets for a stat, or
 * undefined when the character is not shifted or the form leaves the stat be.
 */
function formStatValue(name: string, data: CharacterData): number | undefined {
  if (!data.transformState?.active || !data.class) return undefined;
  const form = getTransformsForClass(data.class)?.forms[data.transformState.active];
  const fieldId = BONUS_NAME_TO_FIELD_ID[name];
  if (!form || !fieldId) return undefined;
  return form.attributes[fieldId] ?? form.skills[fieldId];
}

export interface CountedVoidBonuses {
  /** The Void bonuses the character's stats count now ("+2 Insight"). */
  counted: string[];
  /** Void bonuses an active wildshape form sets aside: the form sets those stats. */
  overridden: string[];
}

/**
 * The Void bonuses of the character's step split the way computeBonusSources
 * counts them: a bonus to a stat an active form sets is set aside while
 * shifted, and a bonus naming no stat of the system counts for nothing.
 */
export function countedVoidBonuses(data: CharacterData, stages: readonly VoidStageData[] = getVoidStages()): CountedVoidBonuses {
  const result: CountedVoidBonuses = { counted: [], overridden: [] };
  for (const bonus of voidBonusesAt(data.voidCorruption, stages)) {
    const parsed = parseBonuses([bonus]);
    const stat = Object.keys(parsed.attributes)[0] ?? Object.keys(parsed.skills)[0];
    if (stat === undefined) continue;
    (formStatValue(stat, data) === undefined ? result.counted : result.overridden).push(bonus);
  }
  return result;
}

export function computeBonusSources(
  name: string,
  distributedValue: number,
  data: CharacterData,
): BonusSources {
  // A "replace" transform (a shapechange) overrides the creature's physical
  // attributes/skills entirely - race/class/religion/Void/gear no longer apply
  // to a stat the form sets while shifted; the others keep all their bonuses.
  const formVal = formStatValue(name, data);
  if (formVal !== undefined) {
    return { race: 0, class: 0, religion: 0, void: 0, equipment: 0, equipmentItems: [], distributed: formVal, total: formVal };
  }

  let raceBonus = 0;
  let classBonus = 0;
  let religionBonus = 0;

  if (data.race) {
    const raceData = RACES[data.race as Race];
    if (raceData) {
      const parsed = parseBonuses(raceData.bonuses);
      raceBonus = parsed.attributes[name] ?? parsed.skills[name] ?? 0;
    }
  }
  if (data.class) {
    const classData = CLASSES[data.class as CharacterClass];
    if (classData) {
      const parsed = parseBonuses(classData.bonuses);
      classBonus = parsed.attributes[name] ?? parsed.skills[name] ?? 0;
    }
  }
  if (data.religion) {
    const relData = RELIGIONS[data.religion as Religion];
    if (relData?.bonuses) {
      const parsed = parseBonuses(relData.bonuses);
      religionBonus = parsed.attributes[name] ?? parsed.skills[name] ?? 0;
    }
  }

  const voidParsed = parseBonuses(voidBonusesAt(data.voidCorruption));
  const voidBonus = voidParsed.attributes[name] ?? voidParsed.skills[name] ?? 0;

  const equipmentItems = equipmentBonusItems(name, data);
  const equipmentBonus = equipmentItems.reduce((sum, it) => sum + it.value, 0);

  return {
    race: raceBonus,
    class: classBonus,
    religion: religionBonus,
    void: voidBonus,
    equipment: equipmentBonus,
    equipmentItems,
    distributed: distributedValue,
    total: raceBonus + classBonus + religionBonus + voidBonus + equipmentBonus + distributedValue,
  };
}

/**
 * Full value of an attribute or skill: distributed points + all bonuses
 * (race, class, religion, Void corruption, equipped gear). Use this anywhere a derived stat
 * needs the *effective* value, e.g. weapon ATK modifiers.
 */
export function getAttributeTotal(name: string, data: CharacterData): number {
  const attrs = data.attributes as Record<string, number>;
  const skills = data.skills as Record<string, number>;
  const distributed = attrs[name] ?? skills[name] ?? 0;
  return computeBonusSources(name, distributed, data).total;
}

/**
 * Attack bonus of a weapon for a character: the weapon's base bonus plus the
 * best modifier among the attributes in its `ability` ("Strength",
 * "Strength/Dexterity" for finesse, or any attribute an admin configured).
 * Attributes use their FULL value (distributed + race/class/religion/Void + gear).
 */
export function computeWeaponAtk(weapon: { ability: string; bonus: string }, data: CharacterData): number {
  const mods = abilityAttributes(weapon.ability).map((a) => getModifier(getAttributeTotal(a, data)));
  const attrMod = mods.length > 0 ? Math.max(...mods) : 0;
  return (parseInt(weapon.bonus) || 0) + attrMod;
}

type EquippedWeapon = CharacterData["equippedWeapons"][number];

/**
 * ATK of an equipped weapon. A weapon from the system's list counts its own
 * ability modifier. A copy of DM equipment counts the modifier of the
 * attribute the DM chose for it, read from the DM equipment so a change
 * there reaches the copy; with none chosen, ATK is the copy's own bonus, as
 * for anything else.
 */
export function equippedWeaponAtk(weapon: EquippedWeapon, data: CharacterData): number {
  const listed = getWeapon(weapon.name);
  if (listed) return computeWeaponAtk(listed, data);
  const dm = backingDmEquipment(weapon, data.dmEquipment);
  if (dm?.type === "weapon" && dm.ability) return computeWeaponAtk({ ability: dm.ability, bonus: weapon.bonus }, data);
  return parseInt(weapon.bonus) || 0;
}
