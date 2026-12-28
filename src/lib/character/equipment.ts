import type { CharacterData, InventoryItem } from "@/lib/schemas/character";
import { WEAPONS, getWeapon, type WeaponData } from "@/lib/domain/weapons";
import { ARMOR, SHIELDS, isBodyPart, type BodyPart } from "@/lib/domain/armor";
import { computeWeaponAtk } from "@/lib/domain/bonus-calc";
import { signed } from "@/lib/domain/creatures";
import { getRules } from "@/lib/domain/rules";
import { addToPack } from "@/lib/character/pack";
import type { GearRef } from "@/lib/schemas/shop";

/** How many weapons a character carries at once (the rules block's weapon slots). */
export function weaponSlots(): number {
  return getRules().weaponSlots;
}

type Patch = Partial<CharacterData>;

/** The weapon added to the equipped list, or null when it is unknown or the hands are full. */
export function equipWeaponPatch(data: CharacterData, weaponName: string): Patch | null {
  const weapon = getWeapon(weaponName);
  if (!weapon || data.equippedWeapons.length >= weaponSlots()) return null;
  const atk = computeWeaponAtk(weapon, data);
  return {
    equippedWeapons: [
      ...data.equippedWeapons,
      {
        name: weapon.name,
        damage: weapon.damage,
        bonus: signed(atk),
        range: weapon.range,
        break: weapon.break,
      },
    ],
  };
}

/** Weapon `index` taken off in the free picker: gone, or into the pack when it came from there. */
export function unequipWeaponPatch(data: CharacterData, index: number): Patch {
  if (data.equippedWeapons[index]?.owned) return takeOffWeaponPatch(data, index);
  return { equippedWeapons: data.equippedWeapons.filter((_, i) => i !== index) };
}

/** The base weapons whose name holds the search text; nothing for an empty search. */
export function searchWeapons(query: string): WeaponData[] {
  return query ? WEAPONS.filter((w) => w.name.toLowerCase().includes(query.toLowerCase())) : [];
}

/**
 * The slot emptied (no name) or given the named base armor. Null when the
 * name is no armor for that slot.
 */
export function equipArmorPatch(data: CharacterData, slot: BodyPart, armorName: string): Patch | null {
  // A piece put on from the pack goes back there when the slot changes.
  const worn = data.equippedArmor.find((a) => a.bodypart === slot);
  const back = worn?.owned ? { inventory: withTakenOff(data.inventory, armorRef(worn), worn) } : {};
  if (!armorName) {
    return { equippedArmor: data.equippedArmor.filter((a) => a.bodypart !== slot), ...back };
  }
  const piece = ARMOR.find((a) => a.name === armorName && a.bodypart === slot);
  if (!piece) return null;
  const existing = data.equippedArmor.filter((a) => a.bodypart !== slot);
  return {
    ...back,
    equippedArmor: [
      ...existing,
      {
        name: piece.name,
        bodypart: slot,
        ac: piece.ac,
        hp: piece.hp,
        maxHp: piece.hp,
        disadvantage: piece.disadvantage,
      },
    ],
  };
}

/** The armor piece's HP set, held between 0 and its max. */
export function armorHpPatch(data: CharacterData, index: number, hp: number): Patch {
  return {
    equippedArmor: data.equippedArmor.map((a, i) =>
      i === index ? { ...a, hp: Math.max(0, Math.min(hp, a.maxHp)) } : a,
    ),
  };
}

/** The shield taken off (no name) or the named base shield. Null when there is no such shield. */
export function equipShieldPatch(shieldName: string): Patch | null {
  if (!shieldName) return { equippedShield: null };
  const shield = SHIELDS.find((s) => s.name === shieldName);
  if (!shield) return null;
  return {
    equippedShield: {
      name: shield.name,
      ac: shield.ac,
      hp: shield.hp,
      maxHp: shield.hp,
      damage: shield.damage,
      disadvantage: shield.disadvantage,
    },
  };
}

/** The shield picked (or none) in the free picker: a shield put on from the pack goes back there. */
export function pickShieldPatch(data: CharacterData, shieldName: string): Patch | null {
  const patch = equipShieldPatch(shieldName);
  if (!patch || !data.equippedShield?.owned) return patch;
  return { ...patch, inventory: withTakenOff(data.inventory, shieldRef(data.equippedShield), data.equippedShield) };
}

/** The shield's HP set, held between 0 and its max. Null without a shield. */
export function shieldHpPatch(data: CharacterData, hp: number): Patch | null {
  if (!data.equippedShield) return null;
  return {
    equippedShield: {
      ...data.equippedShield,
      hp: Math.max(0, Math.min(hp, data.equippedShield.maxHp)),
    },
  };
}

// ─── Owned gear ──────────────────────────────────
// In a campaign a player wears what the character owns: a pack row that knows
// which base weapon, armor piece or shield it is (the shop puts them there).
// "Equip" moves one from the pack into its place, and what was worn there
// goes back to the pack; "take off" puts a base piece back in the pack. An
// owned piece stays owned and a free pick stays a free pick (a `free` row,
// which is never the character's own): a save never makes gear the
// character's own (ownedGearGrowth, lib/character/owned-gear.ts). The DM's
// equipment is not in the pack and only comes off. Where the sheet lets a
// character pick freely (outside a campaign, while it is created, and for
// the DM), the pickers above stay.

type Worn = { name: string; stashId?: number };

/**
 * A worn piece's own markers on a piece put on from a pack row: the
 * character's own, and starting gear when the row is; none for a free
 * row, which stays a free pick when worn.
 */
function ownedFrom(row: InventoryItem | undefined): { owned?: true; starting?: true } {
  if (row?.free) return {};
  return row?.starting ? { owned: true, starting: true } : { owned: true };
}

/** The pack with one less of row `index` (the row goes at 0). */
function takeOne(data: CharacterData, index: number): InventoryItem[] {
  return data.inventory.flatMap((row, i) => (i !== index ? [row] : row.quantity > 1 ? [{ ...row, quantity: row.quantity - 1 }] : []));
}

/** What a worn piece is to the character: its own (and maybe starting gear), or a free pick without `owned`. */
export type WornMarks = { owned?: true; starting?: true };

/**
 * The pack with a worn piece put back, when it is a base piece (`ref`; null
 * for the DM's equipment). An owned piece goes back as the character's own,
 * starting gear with its marker, so a new race or class still takes
 * it back; a free pick (not owned) goes back as a free row (`free`), which
 * stays a free pick. It joins a row of the same piece even when that row has
 * a description, which the row keeps, but never one of another kind: a
 * starting, bought and free piece each stack only with their own (addToPack).
 */
export function withTakenOff(pack: readonly InventoryItem[], ref: GearRef | null, worn: WornMarks | undefined): InventoryItem[] {
  if (!ref) return [...pack];
  const item: InventoryItem = { name: ref.name, description: "", quantity: 1, ref };
  const marked: InventoryItem = !worn?.owned ? { ...item, free: true } : worn.starting ? { ...item, starting: true } : item;
  return addToPack(pack, marked, 1, { anyDescription: true });
}

/** The reference a worn weapon puts in the pack, or null for the DM's equipment and a name the game does not have. */
export function weaponRef(w: Worn): GearRef | null {
  return w.stashId === undefined && getWeapon(w.name) ? { kind: "weapon", name: w.name } : null;
}

/** The reference a worn armor piece puts in the pack (with its HP when damaged), or null when it is not a base piece. */
export function armorRef(a: Worn & { bodypart: string; hp: number; maxHp: number }): GearRef | null {
  if (a.stashId !== undefined || !ARMOR.some((p) => p.name === a.name && p.bodypart === a.bodypart)) return null;
  const ref: GearRef = { kind: "armor", name: a.name, bodypart: a.bodypart };
  return a.hp < a.maxHp ? { ...ref, hp: Math.max(0, a.hp) } : ref;
}

/** The reference a worn shield puts in the pack, or null when it is not a base shield. */
export function shieldRef(s: Worn & { hp: number; maxHp: number }): GearRef | null {
  if (s.stashId !== undefined || !SHIELDS.some((b) => b.name === s.name)) return null;
  return s.hp < s.maxHp ? { kind: "shield", name: s.name, hp: Math.max(0, s.hp) } : { kind: "shield", name: s.name };
}

/** Whether pack row `index` can be equipped now: it is gear the game has, and a weapon needs a free hand. */
export function canEquipFromPack(data: CharacterData, index: number): boolean {
  return equipFromPackPatch(data, index) !== null;
}

/**
 * One of pack row `index` equipped, and what was worn in its place put back
 * in the pack (an owned piece as owned, a free pick as a free row). Null when
 * the row is no gear the game has, or a weapon with every hand full.
 */
export function equipFromPackPatch(data: CharacterData, index: number): Patch | null {
  const ref = data.inventory[index]?.ref;
  if (!ref) return null;
  const pack = takeOne(data, index);
  const own = ownedFrom(data.inventory[index]);
  if (ref.kind === "weapon") {
    // A transformed character's weapons are its form's; Revert puts its own back.
    if (data.transformState.active !== null) return null;
    const weapon = equipWeaponPatch(data, ref.name);
    if (!weapon?.equippedWeapons) return null;
    const list = weapon.equippedWeapons;
    return { equippedWeapons: list.map((w, i) => (i === list.length - 1 ? { ...w, ...own } : w)), inventory: pack };
  }
  if (ref.kind === "armor") {
    // A row from before body parts were stored finds the piece by its name alone.
    const piece = ARMOR.find((a) => a.name === ref.name && (ref.bodypart === undefined || a.bodypart === ref.bodypart));
    if (!piece || !isBodyPart(piece.bodypart)) return null;
    const worn = data.equippedArmor.find((a) => a.bodypart === piece.bodypart);
    const equipped = equipArmorPatch(data, piece.bodypart, piece.name);
    if (!equipped?.equippedArmor) return null;
    const hp = Math.min(ref.hp ?? piece.hp, piece.hp);
    return {
      equippedArmor: equipped.equippedArmor.map((a) => (a.bodypart === piece.bodypart ? { ...a, hp, ...own } : a)),
      inventory: withTakenOff(pack, worn ? armorRef(worn) : null, worn),
    };
  }
  const shield = SHIELDS.find((s) => s.name === ref.name);
  const equipped = equipShieldPatch(ref.name);
  if (!shield || !equipped?.equippedShield) return null;
  return {
    equippedShield: { ...equipped.equippedShield, hp: Math.min(ref.hp ?? shield.hp, shield.hp), ...own },
    inventory: withTakenOff(pack, data.equippedShield ? shieldRef(data.equippedShield) : null, data.equippedShield ?? undefined),
  };
}

/** Weapon `index` taken off, into the pack when it is a base weapon (a free pick as a free row). */
export function takeOffWeaponPatch(data: CharacterData, index: number): Patch {
  const worn = data.equippedWeapons[index];
  return {
    equippedWeapons: data.equippedWeapons.filter((_, i) => i !== index),
    inventory: withTakenOff(data.inventory, worn ? weaponRef(worn) : null, worn),
  };
}

/** The armor in `slot` taken off, into the pack when it is a base piece (a free pick as a free row). */
export function takeOffArmorPatch(data: CharacterData, slot: string): Patch {
  const worn = data.equippedArmor.find((a) => a.bodypart === slot);
  return {
    equippedArmor: data.equippedArmor.filter((a) => a.bodypart !== slot),
    inventory: withTakenOff(data.inventory, worn ? armorRef(worn) : null, worn),
  };
}

/** The shield taken off, into the pack when it is a base shield (a free pick as a free row). */
export function takeOffShieldPatch(data: CharacterData): Patch {
  return {
    equippedShield: null,
    inventory: withTakenOff(data.inventory, data.equippedShield ? shieldRef(data.equippedShield) : null, data.equippedShield ?? undefined),
  };
}
