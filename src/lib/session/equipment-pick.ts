import type { SessionEquipment } from "@/lib/schemas/session";
import type { ArmorData, ShieldData } from "@/lib/domain/armor";
import type { WeaponData } from "@/lib/domain/weapons";

// What a session equipment card writes when the DM picks a base weapon, armor
// or shield: the base piece's values, and its name only while the card has none.

export function cardWeaponPick(equipment: SessionEquipment, w: WeaponData): Partial<SessionEquipment> {
  return {
    baseWeapon: w.name,
    damage: w.damage,
    atkBonus: w.bonus,
    ability: w.ability,
    range: w.range,
    breakVal: String(w.break),
    ...(equipment.name ? {} : { name: w.name }),
  };
}

export function cardArmorPick(equipment: SessionEquipment, a: ArmorData): Partial<SessionEquipment> {
  return {
    baseArmor: a.name,
    bodypart: a.bodypart,
    ac: a.ac,
    hp: a.hp,
    maxHp: a.hp,
    disadvantage: a.disadvantage ?? "",
    ...(equipment.name ? {} : { name: a.name }),
  };
}

export function cardShieldPick(equipment: SessionEquipment, s: ShieldData): Partial<SessionEquipment> {
  return {
    baseArmor: s.name,
    ac: s.ac,
    hp: s.hp,
    maxHp: s.hp,
    damage: s.damage,
    disadvantage: s.disadvantage ?? "",
    ...(equipment.name ? {} : { name: s.name }),
  };
}

/**
 * The HP typed on the card, 0 for anything that is not a number. The card is
 * the item as made, so its HP is also the most it can have (maxHp stayed 0,
 * and the holder saw "HP: 5/0").
 */
export function cardHpPatch(typed: string): Pick<SessionEquipment, "hp" | "maxHp"> {
  return { hp: Number(typed) || 0, maxHp: Number(typed) || 0 };
}
