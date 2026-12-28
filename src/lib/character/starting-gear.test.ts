import { describe, expect, it } from "vitest";
import { CharacterDataSchema, PACK_ROW_ID_PATTERN, type CharacterData } from "@/lib/schemas/character";
import { CLASSES, CLASS_NAMES } from "@/lib/domain/classes";
import { RACE_NAMES, RACES } from "@/lib/domain/races";
import { WEAPONS } from "@/lib/domain/weapons";
import { classChangeFill, computeStartingEquipment } from "@/lib/domain/starting-data";
import { gearForNewChoice } from "./starting-gear";
import {
  equipArmorPatch,
  equipFromPackPatch,
  equipWeaponPatch,
  pickShieldPatch,
  takeOffArmorPatch,
  takeOffShieldPatch,
  takeOffWeaponPatch,
  unequipWeaponPatch,
} from "./equipment";
import { planPlayerGive } from "./player-give";

// The starting gear is the character's own: taken off it goes to the
// pack, and a new race or class takes the old set back so no change of class
// back and forth fills the pack. Classes and races are read from the game
// data (rule 9): the ones with the gear a test needs.

const full = (cls: string): boolean => {
  const g = computeStartingEquipment(cls, null);
  return g.equippedWeapons.length > 0 && g.equippedArmor.length > 0 && g.equippedShield !== null;
};
const weaponOf = (cls: string): string | undefined => computeStartingEquipment(cls, null).equippedWeapons[0]?.name;
const SHIELDED = CLASS_NAMES.find(full);
const OTHER = SHIELDED ? CLASS_NAMES.find((c) => c !== SHIELDED && weaponOf(c) && weaponOf(c) !== weaponOf(SHIELDED)) : undefined;
const RACE = RACE_NAMES[0];
/** A race whose weapon is neither class's nor the first race's. */
const OTHER_RACE = RACE_NAMES.find((r) => {
  const w = RACES[r]?.startingEquipment?.weapon;
  return r !== RACE && w && w !== RACES[RACE]?.startingEquipment?.weapon && w !== weaponOf(SHIELDED ?? "") && w !== weaponOf(OTHER ?? "");
});

/** A character of race and class as the wizard makes it. */
function made(cls: string, race: string | null = RACE, over: Record<string, unknown> = {}): CharacterData {
  return CharacterDataSchema.parse({ race, class: cls, ...computeStartingEquipment(cls, race), ...over });
}

/** The sheet's race-class section: the new choice with its gear. */
function choose(data: CharacterData, cls: string | null, race: string | null = data.race): CharacterData {
  const gear = gearForNewChoice(data, data.inventory, computeStartingEquipment(cls, race)) ?? {};
  return CharacterDataSchema.parse({ ...data, race, class: cls, ...gear });
}

const apply = (data: CharacterData, patch: Partial<CharacterData> | null): CharacterData => CharacterDataSchema.parse({ ...data, ...patch });

/** Every gear piece the character has: worn and in the pack, by kind and name. */
function holdings(data: CharacterData): Record<string, number> {
  const out: Record<string, number> = {};
  const add = (key: string, n: number): void => {
    out[key] = (out[key] ?? 0) + n;
  };
  for (const w of data.equippedWeapons) add(`weapon:${w.name}`, 1);
  for (const a of data.equippedArmor) add(`armor:${a.name}`, 1);
  if (data.equippedShield) add(`shield:${data.equippedShield.name}`, 1);
  for (const row of data.inventory) if (row.ref) add(`${row.ref.kind}:${row.ref.name}`, row.quantity);
  return out;
}

/** Everything taken off into the pack. */
function stripAll(data: CharacterData): CharacterData {
  let d = data;
  while (d.equippedWeapons.length > 0) d = apply(d, unequipWeaponPatch(d, 0));
  for (const a of [...d.equippedArmor]) d = apply(d, takeOffArmorPatch(d, a.bodypart));
  if (d.equippedShield) d = apply(d, takeOffShieldPatch(d));
  return d;
}

describe.skipIf(!SHIELDED || !OTHER)("starting gear is the character's own", () => {
  const cls = SHIELDED ?? "";

  it("is marked owned and starting, every piece", () => {
    const gear = computeStartingEquipment(cls, RACE);
    expect([...gear.equippedWeapons, ...gear.equippedArmor, gear.equippedShield].every((p) => p?.owned === true && p.starting === true)).toBe(true);
  });

  it("goes to the pack with a fresh row id when the free pickers take it off", () => {
    const data = made(cls, null);
    const weapon = apply(data, unequipWeaponPatch(data, 0));
    expect(weapon.inventory).toHaveLength(1);
    expect(weapon.inventory[0]).toMatchObject({
      name: data.equippedWeapons[0].name,
      quantity: 1,
      ref: { kind: "weapon", name: data.equippedWeapons[0].name },
      starting: true,
    });
    expect(weapon.inventory[0].id).toMatch(PACK_ROW_ID_PATTERN);

    const slot = data.equippedArmor[0];
    const armor = apply(data, equipArmorPatch(data, slot.bodypart as Parameters<typeof equipArmorPatch>[1], ""));
    expect(armor.inventory[0]).toMatchObject({ ref: { kind: "armor", name: slot.name, bodypart: slot.bodypart }, starting: true });
    expect(armor.inventory[0].id).toMatch(PACK_ROW_ID_PATTERN);

    const shield = apply(data, pickShieldPatch(data, ""));
    expect(shield.inventory[0]).toMatchObject({ ref: { kind: "shield", name: data.equippedShield?.name }, starting: true });
    expect(shield.inventory[0].id).toMatch(PACK_ROW_ID_PATTERN);
  });

  it("goes to the pack when taken off outside the free pickers too", () => {
    const data = made(cls, null);
    expect(takeOffWeaponPatch(data, 0).inventory).toMatchObject([{ starting: true }]);
    expect(takeOffArmorPatch(data, data.equippedArmor[0].bodypart).inventory).toMatchObject([{ starting: true }]);
    expect(takeOffShieldPatch(data).inventory).toMatchObject([{ starting: true }]);
  });

  it("keeps the marker when put on again from the pack and taken off again", () => {
    const data = made(cls, null);
    const off = apply(data, takeOffWeaponPatch(data, 0));
    const on = apply(off, equipFromPackPatch(off, 0));
    expect(on.equippedWeapons.at(-1)).toMatchObject({ name: data.equippedWeapons[0].name, owned: true, starting: true });
    const again = apply(on, takeOffWeaponPatch(on, on.equippedWeapons.length - 1));
    expect(again.inventory).toMatchObject([{ starting: true }]);
  });

  it("never stacks with a bought row of the same piece, and a bought row put on stays bought", () => {
    const data = made(cls, null);
    const name = data.equippedWeapons[0].name;
    const bought = { id: "bbbbbbbbbbbb", name, description: "", quantity: 1, ref: { kind: "weapon" as const, name } };
    const off = apply(data, takeOffWeaponPatch(apply(data, { inventory: [bought] }), 0));
    expect(off.inventory).toHaveLength(2);
    expect(off.inventory[0]).toEqual(bought);
    expect(off.inventory[1]).toMatchObject({ starting: true, quantity: 1 });
    const worn = apply(off, equipFromPackPatch(off, 0));
    expect(worn.equippedWeapons.at(-1)?.starting).toBeUndefined();
  });

  it("a give hands it on as plain gear and says it was starting gear", () => {
    const data = made(cls, null);
    const off = apply(data, takeOffWeaponPatch(data, 0));
    const row = off.inventory[0];
    expect(row.id).toMatch(/^[0-9a-f]{12}$/);
    const plan = planPlayerGive(off, { inventory: [] }, { kind: "inventory", rowId: row.id ?? "" });
    expect(plan?.startingGear).toBe(true);
    const given = (plan?.to.inventory as Record<string, unknown>[])[0];
    expect(given).toMatchObject({ name: row.name, ref: row.ref });
    expect(given.starting).toBeUndefined();
    const plain = planPlayerGive(CharacterDataSchema.parse({ inventory: [{ id: "cccccccccccc", name: "Rope", description: "", quantity: 1 }] }), { inventory: [] }, { kind: "inventory", rowId: "cccccccccccc" });
    expect(plain?.startingGear).toBeUndefined();
    // The marker on a row without a reference is not starting gear (the server never writes it).
    const marked = CharacterDataSchema.parse({ inventory: [{ id: "dddddddddddd", name: "Ruby", description: "", quantity: 1, starting: true }] });
    expect(planPlayerGive(marked, { inventory: [] }, { kind: "inventory", rowId: "dddddddddddd" })?.startingGear).toBeUndefined();
  });

  it("a free pick from the catalog still goes away when taken off", () => {
    const pick = WEAPONS.find((w) => !computeStartingEquipment(cls, null).equippedWeapons.some((s) => s.name === w.name));
    const data = CharacterDataSchema.parse({ class: cls });
    const on = apply(data, equipWeaponPatch(data, pick?.name ?? ""));
    expect(on.equippedWeapons[0]?.owned).toBeUndefined();
    const off = apply(on, unequipWeaponPatch(on, 0));
    expect(off.equippedWeapons).toEqual([]);
    expect(off.inventory).toEqual([]);
  });
});

describe.skipIf(!SHIELDED || !OTHER)("a new race or class and the starting gear", () => {
  const [a, b] = [SHIELDED ?? "", OTHER ?? ""];

  it("cannot be farmed: taking everything off and changing class back and forth leaves one set", () => {
    let data = made(a);
    for (let i = 0; i < 4; i++) {
      data = choose(stripAll(data), i % 2 === 0 ? b : a);
    }
    // Back on the first class after an even number of changes: its set once, worn, and nothing in the pack.
    data = choose(stripAll(data), a);
    expect(holdings(data)).toEqual(holdings(made(a)));
    expect(data.inventory).toEqual([]);
  });

  it("takes the old set back from what is worn, and puts on the new one", () => {
    const next = choose(made(a), b);
    expect(next.equippedWeapons).toEqual(computeStartingEquipment(b, RACE).equippedWeapons);
    expect(next.equippedShield).toEqual(computeStartingEquipment(b, RACE).equippedShield);
    expect(next.inventory).toEqual([]);
  });

  it("takes back the starting rows from the pack and keeps every other row as it is", () => {
    const name = weaponOf(a) ?? "";
    const data = made(a, null, {
      equippedWeapons: [],
      inventory: [
        { id: "aaaaaaaaaaaa", name, description: "", quantity: 1, ref: { kind: "weapon", name }, starting: true },
        { id: "cccccccccccc", name: "Rope", description: "", quantity: 2, future: 1 },
      ],
    });
    const next = choose(data, b, null);
    expect(next.inventory).toEqual([{ id: "cccccccccccc", name: "Rope", description: "", quantity: 2, future: 1 }]);
  });

  it("never takes a bought copy from the pack when the starting piece is gone", () => {
    const name = weaponOf(a) ?? "";
    const bought = { id: "bbbbbbbbbbbb", name, description: "", quantity: 1, ref: { kind: "weapon" as const, name } };
    // The starting weapon went away (before this release, given away or stolen), and one was bought.
    const data = made(a, null, { equippedWeapons: [], inventory: [bought] });
    expect(choose(data, b, null).inventory).toEqual([bought]);
    // Worn and bought (owned, no starting marker), it goes to the pack.
    const worn = made(a, null, { equippedWeapons: [{ ...computeStartingEquipment(a, null).equippedWeapons[0], starting: undefined }] });
    expect(choose(worn, b, null).inventory.map((r) => r.ref)).toEqual([{ kind: "weapon", name }]);
  });

  it("puts a worn bought piece onto a bought row of it with a description, which keeps it", () => {
    const name = weaponOf(a) ?? "";
    const noted = { id: "bbbbbbbbbbbb", name, description: "Grandad's", quantity: 1, ref: { kind: "weapon" as const, name } };
    const worn = made(a, null, { equippedWeapons: [{ ...computeStartingEquipment(a, null).equippedWeapons[0], starting: undefined }], inventory: [noted] });
    expect(choose(worn, b, null).inventory).toEqual([{ ...noted, quantity: 2 }]);
  });

  it("cannot be farmed when the class was saved without its gear (a PUT of the class, a stale tab)", () => {
    let data = made(a);
    for (let i = 0; i < 3; i++) {
      // The stored class is b while a's set is still worn, then the route picks a again.
      data = CharacterDataSchema.parse({ ...data, class: b });
      data = choose(data, a);
      expect(data.inventory).toEqual([]);
      expect(holdings(data)).toEqual(holdings(made(a)));
    }
    // Taken off into the pack first, the same.
    data = choose(CharacterDataSchema.parse({ ...stripAll(data), class: b }), a);
    expect(data.inventory).toEqual([]);
    expect(holdings(data)).toEqual(holdings(made(a)));
  });

  it("puts bought gear that was worn in the pack, and only takes off a free pick and the DM's equipment", () => {
    const data = made(a, null);
    const bought = WEAPONS.find((w) => w.name !== weaponOf(a) && w.name !== weaponOf(b));
    const worn: CharacterData = CharacterDataSchema.parse({
      ...data,
      equippedWeapons: [
        { name: bought?.name, damage: "", bonus: "", range: "", break: 0, owned: true },
        { name: weaponOf(a), damage: "", bonus: "", range: "", break: 0 },
        { name: "Relic (DM)", damage: "", bonus: "", range: "", break: 0, stashId: 7 },
      ],
    });
    const next = choose(worn, b, null);
    expect(next.inventory.map((r) => r.ref)).toEqual([{ kind: "weapon", name: bought?.name }]);
    expect(next.inventory[0].id).toMatch(PACK_ROW_ID_PATTERN);
    expect(next.equippedWeapons).toEqual(computeStartingEquipment(b, null).equippedWeapons);
  });

  it("a free pick worn in place of the starting weapon does not save the one in the pack", () => {
    let data = made(a, null);
    data = apply(data, unequipWeaponPatch(data, 0));
    data = apply(data, equipWeaponPatch(data, weaponOf(a) ?? ""));
    const next = choose(data, b, null);
    expect(next.inventory.filter((r) => r.ref?.kind === "weapon")).toEqual([]);
  });

  it.skipIf(!OTHER_RACE)("a new race swaps the race's weapon, and back and forth fills nothing", () => {
    let data = made(a);
    for (let i = 0; i < 4; i++) data = choose(stripAll(data), a, i % 2 === 0 ? (OTHER_RACE ?? null) : RACE);
    data = choose(stripAll(data), a, RACE);
    expect(holdings(data)).toEqual(holdings(made(a)));
    expect(data.inventory).toEqual([]);
  });

  it("clearing the class takes the set back, and nothing changes without one before or after", () => {
    const cleared = choose(made(a, null), null, null);
    expect(holdings(cleared)).toEqual({});
    const blank = CharacterDataSchema.parse({ equippedWeapons: [{ name: "Stick", damage: "", bonus: "", range: "", break: 0 }] });
    expect(gearForNewChoice(blank, blank.inventory, computeStartingEquipment(null, null))).toBeNull();
  });

  it("during a wildshape takes back the weapons it put aside, and ends it with its charges", () => {
    const data = made(a, null);
    const shifted = CharacterDataSchema.parse({
      ...data,
      equippedWeapons: [{ name: "Claws", damage: "1d6", bonus: "+0", range: "1", break: 0 }],
      transformState: { active: "bear", charges: 1, maxCharges: 2, originalData: { hp: 9, maxHp: 9, equippedWeapons: data.equippedWeapons } },
    });
    const next = choose(shifted, b, null);
    expect(next.transformState).toEqual({ active: null, charges: 1, maxCharges: 2, originalData: {} });
    expect(next.inventory).toEqual([]);
  });
});

describe("class change fill", () => {
  const arcane = CLASS_NAMES.find((c) => (CLASSES[c]?.arcanaMax ?? 0) > 0);
  const plain = CLASS_NAMES.find((c) => (CLASSES[c]?.arcanaMax ?? 0) === 0 && (CLASSES[c]?.arcanaStart ?? 0) === 0);

  it.skipIf(!arcane || !plain)("sets arcana and its max from the new class when the save sends neither, and no spells", () => {
    expect(classChangeFill({ class: plain }, arcane ?? null, true)).toEqual({ arcana: 0, maxArcana: 0, spells: [] });
    const start = CLASSES[arcane ?? ""];
    expect(classChangeFill({ class: arcane }, plain ?? null, true)).toEqual({
      arcana: Math.min(start?.arcanaStart ?? 0, start?.arcanaMax ?? 0),
      maxArcana: start?.arcanaMax,
      spells: [],
    });
  });

  it.skipIf(!arcane || !plain)("keeps what the save sends, held within the max", () => {
    expect(classChangeFill({ class: plain, arcana: 3, maxArcana: 5, spells: [] }, arcane ?? null, true)).toEqual({});
    const max = CLASSES[arcane ?? ""]?.arcanaMax ?? 0;
    expect(classChangeFill({ class: arcane, arcana: max + 50 }, plain ?? null, true)).toEqual({ arcana: max, maxArcana: max, spells: [] });
    expect(classChangeFill({ class: arcane, maxArcana: 1 }, plain ?? null, true)).toMatchObject({ arcana: Math.min(1, CLASSES[arcane ?? ""]?.arcanaStart ?? 0), maxArcana: 1 });
  });

  it("changes nothing when the class stays or is not sent, and leaves locked spells alone", () => {
    const cls = CLASS_NAMES[0];
    expect(classChangeFill({ class: cls }, cls, true)).toEqual({});
    expect(classChangeFill({ hp: 3 }, cls, true)).toEqual({});
    expect(classChangeFill({ class: null }, cls, false)).toEqual({ arcana: 0, maxArcana: 0 });
  });
});
