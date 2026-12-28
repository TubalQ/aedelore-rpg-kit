import { describe, expect, it } from "vitest";
import { CharacterDataSchema } from "@/lib/schemas/character";
import { abilityAttributes, getModifier, isKnownAbility } from "./attributes";
import { computeWeaponAtk, equippedWeaponAtk } from "./bonus-calc";
import { WEAPONS } from "./weapons";

// A DM weapon counts the modifier of the attribute the DM chose for it.
// The attribute names come from the bundled game data, not from the test.

const [first, second] = abilityAttributesOfSystem();

function abilityAttributesOfSystem(): [string, string] {
  // Two different attributes that weapons in the system use.
  const used = [...new Set(WEAPONS.flatMap((w) => abilityAttributes(w.ability)))];
  if (used.length < 2) throw new Error("the bundled system needs two weapon attributes for this test");
  return [used[0], used[1]];
}

const copy = (name: string, extra: Record<string, unknown> = {}) => ({
  name,
  damage: "1d6",
  bonus: "+2",
  range: "1",
  break: 0,
  ...extra,
});

const character = (dm: Record<string, unknown>, equipped: Record<string, unknown>) =>
  CharacterDataSchema.parse({
    attributes: { [first]: 4, [second]: 6 },
    dmEquipment: [{ name: "Moon Blade", type: "weapon", atkBonus: "+2", ...dm }],
    equippedWeapons: [equipped],
  });

describe("abilityAttributes / isKnownAbility", () => {
  it("splits a combination and trims", () => {
    expect(abilityAttributes(` ${first} / ${second} `)).toEqual([first, second]);
    expect(abilityAttributes("")).toEqual([]);
  });

  it("knows the system's attributes, a combination of them and none", () => {
    expect(isKnownAbility(first)).toBe(true);
    expect(isKnownAbility(`${first}/${second}`)).toBe(true);
    expect(isKnownAbility("")).toBe(true);
    expect(isKnownAbility(`${first}/Not An Attribute`)).toBe(false);
    expect(isKnownAbility("Not An Attribute")).toBe(false);
  });
});

describe("equippedWeaponAtk", () => {
  it("adds the modifier of the DM's attribute, found by stash id", () => {
    const data = character({ ability: first, stashId: 7 }, copy("Renamed (DM)", { stashId: 7 }));
    expect(equippedWeaponAtk(data.equippedWeapons[0], data)).toBe(2 + getModifier(4));
  });

  it("finds the DM equipment by name for copies equipped without a stash id", () => {
    const data = character({ ability: first }, copy("Moon Blade (DM)"));
    expect(equippedWeaponAtk(data.equippedWeapons[0], data)).toBe(2 + getModifier(4));
  });

  it("takes the best of a combination, like a finesse base weapon", () => {
    const data = character({ ability: `${first}/${second}` }, copy("Moon Blade (DM)"));
    expect(equippedWeaponAtk(data.equippedWeapons[0], data)).toBe(2 + getModifier(6));
  });

  it("counts the weapon's own stat bonus in the modifier", () => {
    const data = character(
      { ability: first, bonuses: [{ stat: first, value: 2 }] },
      copy("Moon Blade (DM)"),
    );
    expect(equippedWeaponAtk(data.equippedWeapons[0], data)).toBe(2 + getModifier(6));
  });

  it("is the copy's own bonus when the DM chose no attribute", () => {
    const none = character({}, copy("Moon Blade (DM)"));
    expect(equippedWeaponAtk(none.equippedWeapons[0], none)).toBe(2);
    const empty = character({ ability: "" }, copy("Moon Blade (DM)"));
    expect(equippedWeaponAtk(empty.equippedWeapons[0], empty)).toBe(2);
  });

  it("an attribute the system does not know adds nothing", () => {
    const data = character({ ability: "Not An Attribute" }, copy("Moon Blade (DM)"));
    expect(equippedWeaponAtk(data.equippedWeapons[0], data)).toBe(2);
  });

  it("is the copy's own bonus when no DM equipment backs it", () => {
    const data = character({ ability: first }, copy("Something Else"));
    expect(equippedWeaponAtk(data.equippedWeapons[0], data)).toBe(2);
  });

  it("a weapon from the system's list counts its own ability, as before", () => {
    const listed = WEAPONS[0];
    const data = character({}, copy(listed.name, { bonus: "+9" }));
    expect(equippedWeaponAtk(data.equippedWeapons[0], data)).toBe(computeWeaponAtk(listed, data));
  });
});
