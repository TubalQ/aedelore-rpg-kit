// What the character owns: a pack row that knows which base
// weapon, armor piece or shield it is (`ref`) and is no free pick (`free`),
// and a worn piece marked as the character's own (`owned`), also a weapon a
// wildshape set aside. Owned gear is worth money (the shop buys it back), so
// only the server's own actions (the shop, a give, a theft, a new race or
// class) make or take it. A sheet save may move it between the pack and the
// slots, take it away and change a row's own text, but never make more of it
// or change whether it is starting gear: updateCharacter compares the units
// before and after the save (ownedGearGrowth).
//
// Free picks are the other units: a worn base piece without `owned` (picked
// freely) and a pack row with `ref` and `free` (such a piece taken off). They
// move between the slots and the pack as they like, but a save makes more of
// them only where the sheet picks freely (outside a campaign, while the race
// and class step is open, and for the DM): elsewhere updateCharacter refuses
// it (freeGearGrowth), so a free row written by hand conjures nothing. Pure,
// so tests and the browser can use it.

import { CharacterDataSchema, type CharacterData } from "@/lib/schemas/character";
import type { GearKind, GearRef } from "@/lib/schemas/shop";
import type { Row } from "@/lib/character/raw-data";
import { ARMOR } from "@/lib/domain/armor";
import { armorRef, shieldRef, weaponRef } from "@/lib/character/equipment";
import type { StartingGear } from "@/lib/domain/starting-data";

/** The data keys that hold owned gear: the pack, the slots, and a wildshape's weapons set aside. */
export const OWNED_GEAR_KEYS = ["inventory", "equippedWeapons", "equippedArmor", "equippedShield", "transformState"] as const;
export type OwnedGearKey = (typeof OWNED_GEAR_KEYS)[number];

export type OwnedGearData = Pick<CharacterData, OwnedGearKey>;

const OwnedGearSchema = CharacterDataSchema.pick({
  inventory: true,
  equippedWeapons: true,
  equippedArmor: true,
  equippedShield: true,
  transformState: true,
});

/** The owned-gear keys of stored (or merged) character data, read tolerantly as the sheet reads them. */
export function ownedGearOf(data: Row): OwnedGearData {
  return OwnedGearSchema.parse(data);
}

/** A save that would make owned gear: the first key it grows in, and the thing's name. */
export interface OwnedGearChange {
  field: OwnedGearKey;
  name: string;
}

type Tally = { name: string; starting: boolean; total: number; byField: Partial<Record<OwnedGearKey, number>> };

/**
 * What a unit is: a kind of base gear, or "row" for a pack row without a
 * reference that is marked as starting gear. The server marks only gear with
 * a reference, so such a row is counted to keep a save from adding the
 * marker (or keeping it on a row whose reference it took away), which would
 * keep the row from a thief and a give while the race and class step is
 * open.
 */
type UnitKind = GearKind | "row";

/** A unit's identity: what it is (kind, name, body part) and whether it is starting gear. */
function unitKey(kind: UnitKind, name: string, bodypart: string, starting: boolean): string {
  return JSON.stringify([kind, name, bodypart, starting]);
}

/** An armor reference's body part; a row from before body parts were stored finds it by the name, as equipping does. */
function refBodypart(ref: GearRef): string {
  if (ref.kind !== "armor") return "";
  return ref.bodypart ?? ARMOR.find((a) => a.name === ref.name)?.bodypart ?? "";
}

/** The weapons a wildshape in progress set aside (they come back on Revert); none otherwise. */
function weaponsAside(state: CharacterData["transformState"]): CharacterData["equippedWeapons"] {
  if (state.active === null) return [];
  const aside = CharacterDataSchema.shape.equippedWeapons.safeParse(state.originalData.equippedWeapons);
  return aside.success ? aside.data : [];
}

type AddUnit = (kind: UnitKind, name: string, bodypart: string, starting: boolean, count: number, field: OwnedGearKey) => void;

/** A tally of units per identity, and the function that counts one in. */
function tallies(): { out: Map<string, Tally>; add: AddUnit } {
  const out = new Map<string, Tally>();
  const add: AddUnit = (kind, name, bodypart, starting, count, field) => {
    const key = unitKey(kind, name, bodypart, starting);
    const tally = out.get(key) ?? { name, starting, total: 0, byField: {} };
    tally.total += count;
    tally.byField[field] = (tally.byField[field] ?? 0) + count;
    out.set(key, tally);
  };
  return { out, add };
}

/** Every owned unit, counted per identity (a pack row counts its quantity). */
function ownedUnits(data: OwnedGearData): Map<string, Tally> {
  const { out, add } = tallies();
  for (const row of data.inventory) {
    if (row.ref && row.free === true) continue;
    if (row.ref) add(row.ref.kind, row.ref.name, refBodypart(row.ref), row.starting === true, row.quantity, "inventory");
    else if (row.starting === true) add("row", row.name, "", true, row.quantity, "inventory");
  }
  for (const w of data.equippedWeapons) if (w.owned) add("weapon", w.name, "", w.starting === true, 1, "equippedWeapons");
  for (const w of weaponsAside(data.transformState)) if (w.owned) add("weapon", w.name, "", w.starting === true, 1, "transformState");
  for (const a of data.equippedArmor) if (a.owned) add("armor", a.name, a.bodypart, a.starting === true, 1, "equippedArmor");
  const shield = data.equippedShield;
  if (shield?.owned) add("shield", shield.name, "", shield.starting === true, 1, "equippedShield");
  return out;
}

/**
 * Every free unit, counted per kind, name and body part: a worn base piece
 * without `owned` (the DM's equipment and a name the game lacks are no base
 * piece), a weapon a wildshape set aside without it, and a pack row with a
 * reference marked `free` (its quantity).
 */
function freeUnits(data: OwnedGearData): Map<string, Tally> {
  const { out, add } = tallies();
  for (const row of data.inventory) {
    if (row.ref && row.free === true) add(row.ref.kind, row.ref.name, refBodypart(row.ref), false, row.quantity, "inventory");
  }
  const weapon = (w: CharacterData["equippedWeapons"][number], field: OwnedGearKey): void => {
    if (!w.owned && weaponRef(w)) add("weapon", w.name, "", false, 1, field);
  };
  for (const w of data.equippedWeapons) weapon(w, "equippedWeapons");
  for (const w of weaponsAside(data.transformState)) weapon(w, "transformState");
  for (const a of data.equippedArmor) if (!a.owned && armorRef(a)) add("armor", a.name, a.bodypart, false, 1, "equippedArmor");
  const shield = data.equippedShield;
  if (shield && !shield.owned && shieldRef(shield)) add("shield", shield.name, "", false, 1, "equippedShield");
  return out;
}

/** The first unit `next` has more of than `allowed`, with the key it grew in; null when none grew. */
function firstGrowth(allowed: ReadonlyMap<string, Tally>, next: ReadonlyMap<string, Tally>): OwnedGearChange | null {
  for (const [key, tally] of next) {
    const before = allowed.get(key);
    if (tally.total <= (before?.total ?? 0)) continue;
    const fields = OWNED_GEAR_KEYS.filter((f) => tally.byField[f] !== undefined);
    const field = fields.find((f) => (tally.byField[f] ?? 0) > (before?.byField[f] ?? 0)) ?? fields[0] ?? "inventory";
    return { field, name: tally.name };
  }
  return null;
}

/**
 * The first free unit `next` has more of than `stored`, or null. A free pick
 * moved between a slot and the pack, swapped or taken away holds; a free row
 * written by hand, a quantity raised or a piece picked in a slot does not.
 * Checked only where the sheet does not pick freely (updateCharacter): there
 * a save cannot conjure gear, owned or free.
 */
export function freeGearGrowth(stored: OwnedGearData, next: OwnedGearData): OwnedGearChange | null {
  return firstGrowth(freeUnits(stored), freeUnits(next));
}

const NO_TRANSFORM: CharacterData["transformState"] = { active: null, charges: 0, maxCharges: 0, originalData: {} };

/**
 * The first owned unit `next` has more of than `stored`, or null. Units are
 * counted per kind, name, body part and starting flag, over the pack's rows
 * with a reference (free rows aside) and the worn pieces marked owned (a
 * wildshape's weapons set aside count as worn), so a move between the pack
 * and a slot, a swap, a piece taken off or away, and a row's text changed
 * all hold, while a row with a reference the character did not own, a free
 * row's marker taken away, a quantity raised, a worn piece marked owned, or
 * a starting flag added or removed does not (also the flag on a row without
 * a reference: the server never writes that).
 *
 * `newSet`: the save changes the race or class and sends the gear the sheet
 * worked out for it (gearForNewChoice): every starting unit held may go, and
 * the new choice's starting set (computeStartingEquipment) may come.
 */
export function ownedGearGrowth(stored: OwnedGearData, next: OwnedGearData, newSet?: StartingGear | null): OwnedGearChange | null {
  const allowed = ownedUnits(stored);
  if (newSet) {
    for (const [key, tally] of allowed) if (tally.starting) allowed.delete(key);
    for (const [key, tally] of ownedUnits({ ...newSet, inventory: [], transformState: NO_TRANSFORM })) allowed.set(key, tally);
  }
  return firstGrowth(allowed, ownedUnits(next));
}

/**
 * The keys the sheet drops from a refused save together with `key`: every
 * owned-gear key when it is one, since a move spans the pack and a slot and
 * half of it would be refused again; else the key alone.
 */
export function keysRefusedWith(key: string): readonly string[] {
  return OWNED_GEAR_KEYS.some((k) => k === key) ? OWNED_GEAR_KEYS : [key];
}
