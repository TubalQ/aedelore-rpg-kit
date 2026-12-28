import type { CharacterData } from "@/lib/schemas/character";
import { resolveWearSlot, wornPerSlot, wornPieceIndexes, wornThatCount } from "@/lib/domain/wear-slots";
import { DM_COPY_SUFFIX } from "@/lib/stash/holdings";
import { armorRef, shieldRef, weaponSlots, withTakenOff } from "./equipment";

type Patch = Partial<CharacterData>;
export type DmItem = CharacterData["dmEquipment"][number];

type EquippedWeapon = CharacterData["equippedWeapons"][number];
type EquippedArmor = CharacterData["equippedArmor"][number];
type EquippedShield = NonNullable<CharacterData["equippedShield"]>;

/**
 * The equipped copy of a DM weapon, built from the DM item. Equipping and
 * reading the sheet both use it, so a change to the item in the stash
 * (damage, bonuses, name) reaches the copy in the hands.
 */
export function dmWeaponCopy(eq: DmItem): EquippedWeapon {
  return {
    name: `${eq.name}${DM_COPY_SUFFIX}`,
    damage: eq.damage ?? "1d6",
    bonus: eq.atkBonus ?? "+0",
    range: eq.range ?? "1",
    break: parseInt(eq.breakVal ?? "0"),
    advantage: eq.advantage,
    disadvantage: eq.disadvantage,
    bonuses: eq.bonuses,
    specialEffect: eq.specialEffect,
    stashId: eq.stashId,
  };
}

/** The worn copy of a DM armour piece in `bodypart`, at `hp` (the holder's own; the item's when left out). */
export function dmArmorCopy(eq: DmItem, bodypart: string, hp?: number): EquippedArmor {
  return {
    name: `${eq.name}${DM_COPY_SUFFIX}`,
    bodypart,
    ac: eq.ac ?? 0,
    hp: hp ?? eq.hp ?? eq.maxHp ?? 10,
    maxHp: eq.maxHp ?? eq.hp ?? 10,
    disadvantage: eq.disadvantage ?? null,
    advantage: eq.advantage,
    bonuses: eq.bonuses,
    specialEffect: eq.specialEffect,
    stashId: eq.stashId,
  };
}

/** The equipped copy of a DM shield at `hp` (the holder's own; the item's when left out). */
export function dmShieldCopy(eq: DmItem, hp?: number): EquippedShield {
  return {
    name: `${eq.name}${DM_COPY_SUFFIX}`,
    ac: eq.ac ?? 10,
    hp: hp ?? eq.hp ?? eq.maxHp ?? 10,
    maxHp: eq.maxHp ?? eq.hp ?? 10,
    damage: eq.damage ?? "1d6",
    disadvantage: eq.disadvantage ?? null,
    advantage: eq.advantage,
    bonuses: eq.bonuses,
    specialEffect: eq.specialEffect,
    stashId: eq.stashId,
  };
}

export interface DmWornView {
  /** Where piece `index` is in the worn list, or -1 when it is not worn. */
  wornIndex: (index: number) => number;
  /** How many misc items of this sort are worn now (the server checks the same count). */
  wornInSlot: (slotName: string) => number;
  /** The worn misc pieces within their sort's limit, whose bonuses apply. */
  counting: Set<number>;
}

/**
 * Misc equipment (ring, amulet ...) has no slot: it is worn or not, and its
 * bonuses count while it is worn. Each worn reference is one piece, found
 * as the bonuses and the server find it (wornPieceIndexes).
 */
export function dmWornView(data: CharacterData): DmWornView {
  const pieceOfRef = wornPieceIndexes(data.dmEquipment, data.wornItems);
  const wornIndex = (index: number): number => pieceOfRef.indexOf(index);
  const wornInSlot = (slotName: string): number =>
    wornPerSlot(data.dmEquipment, data.wornItems).get(slotName) ?? 0;

  // Worn misc items past their sort's limit (the limit lowered in
  // /system-admin, or saved before the server checked it) stay worn but give nothing, counted in put-on order like the bonuses.
  const wornMisc = data.dmEquipment
    .map((eq, i) => ({ i, wearSlot: eq.wearSlot, at: eq.type === "misc" ? wornIndex(i) : -1 }))
    .filter((w) => w.at >= 0)
    .sort((a, b) => a.at - b.at);
  const counting = new Set(wornThatCount(wornMisc).flatMap((fits, k) => (fits ? [wornMisc[k].i] : [])));
  return { wornIndex, wornInSlot, counting };
}

/**
 * The DM items with the HP of their worn copy. The holder's HP lives on
 * the copy in `equippedArmor`/`equippedShield`, which the player changes on
 * the sheet; the item's own row is not touched then. Every view of the item
 * (the DM's Special equipment and its buttons, the shop) reads this HP, so
 * the DM counts from what the player sees.
 */
export function dmItemsWithWornHp(data: CharacterData, items: readonly DmItem[] = data.dmEquipment): DmItem[] {
  return items.map((eq) => {
    if (eq.type !== "armor" && eq.type !== "shield") return eq;
    const dmName = `${eq.name}${DM_COPY_SUFFIX}`;
    const same = (c: { name: string; stashId?: number }) => (eq.stashId != null && c.stashId === eq.stashId) || c.name === dmName;
    const copy = eq.type === "armor" ? data.equippedArmor.find(same) : data.equippedShield && same(data.equippedShield) ? data.equippedShield : undefined;
    return copy && copy.hp !== eq.hp ? { ...eq, hp: copy.hp } : eq;
  });
}

// Ett DM-föremål ska bara kunna utrustas EN gång - utan spärren kunde
// upprepade tryck stapla kopior (och deras stat-bonusar) upp till vapentaket.
export function isDmItemEquipped(data: CharacterData, eq: DmItem): boolean {
  const dmName = `${eq.name}${DM_COPY_SUFFIX}`;
  const same = (c: { name: string; stashId?: number }) => (eq.stashId != null && c.stashId === eq.stashId) || c.name === dmName;
  if (eq.type === "weapon") return data.equippedWeapons.some(same);
  if (eq.type === "armor") return data.equippedArmor.some(same);
  if (eq.type === "shield") return !!data.equippedShield && same(data.equippedShield);
  return dmWornView(data).wornIndex(data.dmEquipment.indexOf(eq)) >= 0;
}

/** The misc piece put on, or null when it is worn already or its sort is full. */
export function wearDmItemPatch(data: CharacterData, index: number): Patch | null {
  const eq = data.dmEquipment[index];
  const view = dmWornView(data);
  if (eq.type !== "misc" || view.wornIndex(index) >= 0) return null;
  const slot = resolveWearSlot(eq.wearSlot);
  if (!slot || view.wornInSlot(slot.name) >= slot.limit) return null;
  return { wornItems: [...data.wornItems, { name: eq.name, stashId: eq.stashId }] };
}

/** The misc piece taken off, or null when it is not worn. */
export function takeOffDmItemPatch(data: CharacterData, index: number): Patch | null {
  const at = dmWornView(data).wornIndex(index);
  if (at < 0) return null;
  return { wornItems: data.wornItems.filter((_, i) => i !== at) };
}

/** A copy of the DM weapon among the equipped ones, or null when the hands are full or it is equipped already. */
export function equipDmWeaponPatch(data: CharacterData, index: number): Patch | null {
  const eq = data.dmEquipment[index];
  if (eq.type !== "weapon" || data.equippedWeapons.length >= weaponSlots()) return null;
  if (isDmItemEquipped(data, eq)) return null;
  return {
    equippedWeapons: [...data.equippedWeapons, dmWeaponCopy(eq)],
  };
}

/** A copy of the DM armor in its body part, in place of what was there; null without a body part. */
export function equipDmArmorPatch(data: CharacterData, index: number): Patch | null {
  const eq = data.dmEquipment[index];
  if (eq.type !== "armor" || !eq.bodypart) return null;
  const slot = eq.bodypart as string;
  const existing = data.equippedArmor.filter((a) => a.bodypart !== slot);
  const worn = data.equippedArmor.find((a) => a.bodypart === slot);
  return {
    // A base piece worn there goes back to the pack, not away.
    inventory: withTakenOff(data.inventory, worn ? armorRef(worn) : null, worn),
    equippedArmor: [...existing, dmArmorCopy(eq, slot)],
  };
}

/** A copy of the DM shield as the equipped shield. */
export function equipDmShieldPatch(data: CharacterData, index: number): Patch | null {
  const eq = data.dmEquipment[index];
  if (eq.type !== "shield") return null;
  return {
    inventory: withTakenOff(data.inventory, data.equippedShield ? shieldRef(data.equippedShield) : null, data.equippedShield ?? undefined),
    equippedShield: dmShieldCopy(eq),
  };
}
