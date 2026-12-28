import type { DmEquipment, DmEquipmentBonus } from "@/lib/schemas/character";
import { BODY_PARTS, type ArmorData, type ShieldData } from "@/lib/domain/armor";
import type { WeaponData } from "@/lib/domain/weapons";
import type { EquipmentType, Rarity } from "@/lib/domain/equipment-labels";
import { resolveWearSlot } from "@/lib/domain/wear-slots";

// The DM's equipment form (giving from the DM panel, creating in and editing
// the campaign stash) as plain data: the fields as typed, what a base item
// fills in, and the piece the form gives.

export interface DmEquipmentDraft {
  name: string;
  type: EquipmentType;
  rarity: Rarity;
  description: string;
  baseWeapon: string;
  baseArmor: string;
  damage: string;
  atkBonus: string;
  ability: string;
  range: string;
  breakVal: string;
  ac: string;
  hp: string;
  bodypart: string;
  wearSlot: string;
  advantage: string;
  disadvantage: string;
  specialEffect: string;
  bonuses: DmEquipmentBonus[];
}

const str = (v: unknown): string => (v === undefined || v === null ? "" : String(v));

/** The form's fields for a new piece, or for editing `initial`. */
export function draftFrom(initial?: DmEquipment): DmEquipmentDraft {
  return {
    name: initial?.name ?? "",
    type: initial?.type ?? "weapon",
    rarity: initial?.rarity ?? "common",
    description: initial?.description ?? "",
    baseWeapon: initial?.baseWeapon ?? "",
    baseArmor: initial?.baseArmor ?? "",
    damage: initial?.damage ?? "",
    atkBonus: initial?.atkBonus ?? "",
    ability: initial?.ability ?? "",
    range: initial?.range ?? "",
    breakVal: initial?.breakVal ?? "",
    ac: str(initial?.ac),
    hp: str(initial?.maxHp ?? initial?.hp),
    bodypart: initial?.bodypart ?? BODY_PARTS[0],
    wearSlot: resolveWearSlot(initial?.wearSlot)?.name ?? "",
    advantage: initial?.advantage ?? "",
    disadvantage: initial?.disadvantage ?? "",
    specialEffect: initial?.specialEffect ?? "",
    bonuses: initial?.bonuses ?? [],
  };
}

/** The form emptied after giving or cancelling. The worn sort stays as it was. */
export function clearedDraft(draft: DmEquipmentDraft): DmEquipmentDraft {
  return { ...draftFrom(), wearSlot: draft.wearSlot };
}

/** What picking a base weapon fills in; the name only when none is typed. */
export function weaponPick(draft: DmEquipmentDraft, w: WeaponData): Partial<DmEquipmentDraft> {
  return {
    damage: w.damage,
    atkBonus: w.bonus,
    ability: w.ability,
    range: w.range,
    breakVal: String(w.break),
    ...(draft.name.trim() ? {} : { name: w.name }),
  };
}

/** What picking a base armor fills in; the name only when none is typed. */
export function armorPick(draft: DmEquipmentDraft, a: ArmorData): Partial<DmEquipmentDraft> {
  return {
    bodypart: a.bodypart,
    ac: String(a.ac),
    hp: String(a.hp),
    disadvantage: a.disadvantage ?? "",
    ...(draft.name.trim() ? {} : { name: a.name }),
  };
}

/** What picking a base shield fills in; the name only when none is typed. */
export function shieldPick(draft: DmEquipmentDraft, s: ShieldData): Partial<DmEquipmentDraft> {
  return {
    ac: String(s.ac),
    hp: String(s.hp),
    damage: s.damage,
    disadvantage: s.disadvantage ?? "",
    ...(draft.name.trim() ? {} : { name: s.name }),
  };
}

/**
 * The piece the form gives, with only the fields its type has, or null while
 * it has no name.
 */
export function equipmentFromDraft(d: DmEquipmentDraft): DmEquipment | null {
  if (!d.name.trim()) return null;
  const { type } = d;
  const isWeaponish = type === "weapon" || type === "misc";
  const isArmorish = type === "armor" || type === "shield";
  return {
    name: d.name.trim(),
    type,
    rarity: d.rarity,
    description: d.description.trim() || undefined,
    baseWeapon: type === "weapon" ? d.baseWeapon || undefined : undefined,
    baseArmor: isArmorish ? d.baseArmor || undefined : undefined,
    damage: type === "weapon" || type === "shield" ? d.damage.trim() || undefined : undefined,
    atkBonus: type === "weapon" ? d.atkBonus.trim() || undefined : undefined,
    ability: type === "weapon" ? d.ability || undefined : undefined,
    range: type === "weapon" ? d.range.trim() || undefined : undefined,
    breakVal: type === "weapon" ? d.breakVal.trim() || undefined : undefined,
    bodypart: type === "armor" ? d.bodypart : undefined,
    wearSlot: type === "misc" ? d.wearSlot || undefined : undefined,
    ac: isArmorish ? (d.ac ? Number(d.ac) : undefined) : undefined,
    hp: isArmorish ? (d.hp ? Number(d.hp) : undefined) : undefined,
    maxHp: isArmorish ? (d.hp ? Number(d.hp) : undefined) : undefined,
    advantage: isWeaponish ? d.advantage.trim() || undefined : undefined,
    disadvantage: isArmorish ? d.disadvantage.trim() || undefined : undefined,
    specialEffect: d.specialEffect.trim() || undefined,
    bonuses: d.bonuses.filter((b) => b.stat.trim()).length > 0
      ? d.bonuses.filter((b) => b.stat.trim())
      : undefined,
  };
}
