import { describe, expect, it } from "vitest";
import { SessionEquipmentSchema } from "@/lib/schemas/session";
import { cardArmorPick, cardHpPatch, cardShieldPick, cardWeaponPick } from "./equipment-pick";

const weapon = { name: "Test Sword", type: "Melee", subtype: "", ability: "Strength", bonus: "+1", damage: "1d8", range: "1", break: 3 };
const armor = { name: "Test Coat", bodypart: "body", type: "Light", hp: 4, ac: 2, disadvantage: null };
const shield = { name: "Test Shield", hp: 6, ac: 1, damage: "1d4", disadvantage: "-1 Acro" };

const unnamed = SessionEquipmentSchema.parse({});
const named = SessionEquipmentSchema.parse({ name: "Mine" });

describe("cardWeaponPick", () => {
  it("writes the base weapon's values and its name on an unnamed card", () => {
    expect(cardWeaponPick(unnamed, weapon)).toEqual({
      baseWeapon: "Test Sword", damage: "1d8", atkBonus: "+1", ability: "Strength", range: "1", breakVal: "3", name: "Test Sword",
    });
  });

  it("keeps a card's own name", () => {
    expect(cardWeaponPick(named, weapon)).not.toHaveProperty("name");
  });
});

describe("cardArmorPick", () => {
  it("writes body part, AC, HP as most HP too, and an empty disadvantage for none", () => {
    expect(cardArmorPick(unnamed, armor)).toEqual({
      baseArmor: "Test Coat", bodypart: "body", ac: 2, hp: 4, maxHp: 4, disadvantage: "", name: "Test Coat",
    });
    expect(cardArmorPick(named, armor)).not.toHaveProperty("name");
  });
});

describe("cardShieldPick", () => {
  it("writes AC, HP as most HP too, damage and disadvantage", () => {
    expect(cardShieldPick(unnamed, shield)).toEqual({
      baseArmor: "Test Shield", ac: 1, hp: 6, maxHp: 6, damage: "1d4", disadvantage: "-1 Acro", name: "Test Shield",
    });
    expect(cardShieldPick(named, shield)).not.toHaveProperty("name");
  });
});

describe("cardHpPatch", () => {
  it("sets HP and most HP to the typed number", () => {
    expect(cardHpPatch("5")).toEqual({ hp: 5, maxHp: 5 });
  });

  it("reads anything that is not a number as 0", () => {
    expect(cardHpPatch("")).toEqual({ hp: 0, maxHp: 0 });
    expect(cardHpPatch("abc")).toEqual({ hp: 0, maxHp: 0 });
  });
});
