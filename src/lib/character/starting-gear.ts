// A new race or class and the gear: the starting gear is the
// character's own (taken off, it goes to the pack), so a new choice must not
// leave the old starting gear with the character as well, or changing class
// back and forth would fill the pack with a set per change. Starting gear
// carries a marker of its own (`starting`, computeStartingEquipment), worn and
// in the pack, and a new choice takes back every piece and row that has it,
// whatever the stored race and class say: a class saved without its gear (a
// PUT of the class alone, a stale tab) cannot make the worn set count as
// bought. Gear the character bought (owned, without the marker) goes to the
// pack, and a bought row in the pack is never taken, also one with the name
// of a starting piece. A free pick from the catalog and the DM's equipment
// are only taken off. One function for the sheet's race-class section, the
// race-class route and a save that changes the race or class
// (updateCharacter). A wildshape in progress ends with the new choice: its
// form's attack is no gear, and the weapons it put aside are what the
// character wears, so a Revert after the change cannot bring the old set
// back. Pure, so the browser can use it.

import type { CharacterData, InventoryItem } from "@/lib/schemas/character";
import { CharacterDataSchema, InventoryItemSchema } from "@/lib/schemas/character";
import type { GearRef } from "@/lib/schemas/shop";
import type { Row } from "@/lib/character/raw-data";
import { addToPack } from "@/lib/character/pack";
import { armorRef, shieldRef, weaponRef } from "@/lib/character/equipment";
import { computeStartingEquipment, type StartingGear } from "@/lib/domain/starting-data";

type Stored = Pick<CharacterData, "class" | "race" | "transformState"> & StartingGear;

/** What the new choice writes: the gear worn, the pack, and the transform ended. */
export type NewChoiceGear<T> = StartingGear & { inventory: (T | InventoryItem)[]; transformState: CharacterData["transformState"] };

/** The worn gear as references, each with whether it is the character's own and starting gear. DM equipment and names the game lacks have no reference. */
function wornRefs(gear: StartingGear): { ref: GearRef | null; owned: boolean; starting: boolean }[] {
  const of = (ref: GearRef | null, piece: { owned?: true; starting?: true }) => ({ ref, owned: piece.owned === true, starting: piece.starting === true });
  return [
    ...gear.equippedWeapons.map((w) => of(weaponRef(w), w)),
    ...gear.equippedArmor.map((a) => of(armorRef(a), a)),
    ...(gear.equippedShield ? [of(shieldRef(gear.equippedShield), gear.equippedShield)] : []),
  ];
}

/** What is worn: during a wildshape, the weapons it put aside instead of the form's attack. */
function wornGear(stored: Stored): StartingGear {
  if (stored.transformState.active === null) return stored;
  const aside = CharacterDataSchema.shape.equippedWeapons.safeParse(stored.transformState.originalData.equippedWeapons);
  return { ...stored, equippedWeapons: aside.success ? aside.data : [] };
}

/** Whether a pack row is starting gear taken off. */
function isStartingRow(row: unknown): boolean {
  return InventoryItemSchema.safeParse(row).data?.starting === true;
}

/**
 * The gear after a new race or class: `next` worn (the new choice's starting
 * set, computeStartingEquipment), and the pack with every starting row taken
 * back and the bought gear that was worn put in. Every worn piece marked as
 * starting gear is taken back too. Pack rows that stay keep every key they
 * have. A wildshape ends, with its charges kept. Null when neither the old
 * choice nor the new one has starting gear and the character holds none:
 * what is worn stays as it is.
 */
export function gearForNewChoice<T extends Row | InventoryItem>(
  stored: Stored,
  pack: readonly T[],
  next: StartingGear,
): NewChoiceGear<T> | null {
  const worn = wornRefs(wornGear(stored));
  const holdsStarting = worn.some((w) => w.starting) || pack.some(isStartingRow);
  const hadSet = wornRefs(computeStartingEquipment(stored.class, stored.race)).some((w) => w.ref !== null);
  const getsSet = wornRefs(next).some((w) => w.ref !== null);
  if (!holdsStarting && !hadSet && !getsSet) return null;
  let inventory: (T | InventoryItem)[] = pack.filter((row) => !isStartingRow(row));
  for (const { ref, owned, starting } of worn) {
    // Starting gear is taken back; a free pick (not owned) and the DM's
    // equipment (no reference) only come off.
    if (!ref || !owned || starting) continue;
    // Bought gear taken off joins its row as a piece taken off does (withTakenOff).
    inventory = addToPack(inventory, { name: ref.name, description: "", quantity: 1, ref }, 1, { anyDescription: true });
  }
  const transformState = { ...stored.transformState, active: null, originalData: {} };
  return { ...next, inventory, transformState };
}

/**
 * Whether the character's starting gear must stay with it: while its
 * race and class step is open, a new choice would put on a new set, so a
 * starting piece that left (given, stolen or sold) would be a set for free.
 * One rule for every way gear can leave the character.
 */
export function startingGearLocked(locks: { raceClassLocked: boolean }): boolean {
  return !locks.raceClassLocked;
}

/**
 * Whether a pack row is starting gear that startingGearLocked keeps with the
 * character: a base piece (with a `ref`) marked as starting gear. The server
 * marks only such rows; the marker on a row without a reference (which a
 * sheet save cannot add, ownedGearGrowth) does not lock it. One test for a
 * give, a theft and a sale.
 */
export function isStartingGearRow(row: Pick<InventoryItem, "ref" | "starting">): boolean {
  return row.ref !== undefined && row.starting === true;
}
