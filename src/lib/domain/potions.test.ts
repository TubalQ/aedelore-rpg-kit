import { describe, expect, it } from "vitest";
import { potions as potionsSchema } from "@/lib/schemas/system-data";
import { POTION_COUNT_MAX } from "@/lib/schemas/character";
import { potionCap, potionEffect, potionForClass, potionLabel, potionStart, potionViolation, resetPotions, sheetPotions, startingPotions } from "./potions";

// Example potions as test data, independent of the active system.
const def = potionsSchema.parse({
  potions: [
    { id: "adrenaline", name: "Adrenaline", labelSv: "Adrenalin", labelEn: "Adrenaline", effect: "+3 or ignore 1 HP.", start: 1, max: 0 },
    { id: "antidote", name: "Antidote", labelSv: "Motgift", labelEn: "Antidote", effect: "Halts the poison.", start: 1, max: 0 },
    { id: "poison", name: "Poison", effect: "Poisoned.", start: 1, max: 0 },
    {
      id: "mana-elixir",
      name: "Mana Elixir",
      effect: "Restores 10 Arcana.",
      effectSv: "Ger tillbaka 10 Arcana.",
      start: 0,
      classStart: [
        { class: "Wizard", count: 2 },
        { class: "Cleric", count: 1 },
      ],
      onlyClasses: ["Wizard", "Cleric"],
      max: 4,
    },
    { id: "healing-potion", name: "Healing Potion", effect: "1D10 HP.", start: 0, max: 0 },
  ],
});
const list = def.potions;
const byId = (id: string) => {
  const p = list.find((x) => x.id === id);
  if (!p) throw new Error(`no potion ${id}`);
  return p;
};

describe("potions", () => {
  it("gives every class one Adrenaline, Antidote and Poison, and Mana Elixir only to Wizard (2) and Cleric (1)", () => {
    expect(startingPotions("Fighter", list)).toEqual({ adrenaline: 1, antidote: 1, poison: 1, "healing-potion": 0 });
    expect(startingPotions("Wizard", list)).toEqual({ adrenaline: 1, antidote: 1, poison: 1, "mana-elixir": 2, "healing-potion": 0 });
    expect(startingPotions("Cleric", list)["mana-elixir"]).toBe(1);
    expect(startingPotions("Ranger", list)).not.toHaveProperty("mana-elixir");
  });

  it("leaves a class-only potion out without a class", () => {
    expect(potionForClass(byId("mana-elixir"), null)).toBe(false);
    expect(potionStart(byId("mana-elixir"), null)).toBe(0);
    expect(startingPotions(null, list)).toEqual({ adrenaline: 1, antidote: 1, poison: 1, "healing-potion": 0 });
  });

  it("lists the class's potions, and any other the character holds some of", () => {
    expect(sheetPotions("Fighter", {}, list).map((p) => p.id)).toEqual(["adrenaline", "antidote", "poison", "healing-potion"]);
    expect(sheetPotions("Fighter", { "mana-elixir": 1 }, list).map((p) => p.id)).toContain("mana-elixir");
    expect(sheetPotions("Wizard", {}, list).map((p) => p.id)).toContain("mana-elixir");
  });

  it("lists a count under an id the game no longer has last, by its id, without cap", () => {
    const rows = sheetPotions("Fighter", { gone: 2, "also-gone": 0 }, list);
    expect(rows.map((p) => p.id)).toEqual(["adrenaline", "antidote", "poison", "healing-potion", "gone"]);
    expect(rows.at(-1)).toMatchObject({ name: "gone", effect: "", max: 0 });
  });

  it("names a potion and its effect in the reader's language", () => {
    expect(potionLabel(byId("antidote"), "sv")).toBe("Motgift");
    expect(potionLabel(byId("antidote"), "en")).toBe("Antidote");
    expect(potionEffect(byId("mana-elixir"), "sv")).toBe("Ger tillbaka 10 Arcana.");
    expect(potionEffect({ ...byId("mana-elixir"), effectSv: "" }, "sv")).toBe("Restores 10 Arcana.");
  });

  it("refuses a count above a capped potion", () => {
    expect(potionViolation({ "mana-elixir": 5 }, {}, def.potions, "Wizard")).toEqual({ reason: "potion_over_max", field: "potions", potion: "Mana Elixir", potionSv: "Mana Elixir", max: 4 });
    expect(potionViolation({ "mana-elixir": 4, adrenaline: 50 }, {}, def.potions, "Wizard")).toBeNull();
    expect(potionViolation({}, {}, def.potions, null)).toBeNull();
  });

  it("caps a potion without a max, and one the game no longer lists, at what a count holds", () => {
    expect(potionCap(byId("adrenaline"))).toBe(POTION_COUNT_MAX);
    expect(potionCap(undefined)).toBe(POTION_COUNT_MAX);
    expect(potionCap(byId("mana-elixir"))).toBe(4);
    expect(potionCap({ ...byId("mana-elixir"), max: POTION_COUNT_MAX + 5 })).toBe(POTION_COUNT_MAX);
    expect(potionViolation({ adrenaline: POTION_COUNT_MAX }, {}, def.potions, null)).toBeNull();
    expect(potionViolation({ adrenaline: POTION_COUNT_MAX + 1 }, {}, def.potions, null)).toMatchObject({ reason: "potion_over_max", potion: "Adrenaline", max: POTION_COUNT_MAX });
    expect(potionViolation({ gone: 99 }, {}, def.potions, null)).toBeNull();
    expect(potionViolation({ gone: POTION_COUNT_MAX + 1 }, {}, def.potions, null)).toEqual({ reason: "potion_over_max", field: "potions", potion: "gone", potionSv: "gone", max: POTION_COUNT_MAX });
  });

  it("lets a count above a lowered cap stay or go down, and refuses only one that rises past it", () => {
    const lowered = def.potions.map((p) => (p.id === "mana-elixir" ? { ...p, max: 2 } : p));
    const stored = { "mana-elixir": 4, adrenaline: 1 };
    expect(potionViolation({ "mana-elixir": 4, adrenaline: 0 }, stored, lowered, "Wizard")).toBeNull();
    expect(potionViolation({ "mana-elixir": 3, adrenaline: 1 }, stored, lowered, "Wizard")).toBeNull();
    expect(potionViolation({ "mana-elixir": 5 }, stored, lowered, "Wizard")).toMatchObject({ max: 2 });
    expect(potionViolation({ "mana-elixir": 3 }, {}, lowered, "Wizard")).toMatchObject({ max: 2 });
  });

  it("refuses a raise of a potion the class does not have, and lets its count stay or fall", () => {
    const notFor = { reason: "potion_not_for_class", field: "potions", potion: "Mana Elixir", potionSv: "Mana Elixir", classes: ["Wizard", "Cleric"] };
    // A class without the potion, and no class at all: a raise is refused.
    expect(potionViolation({ "mana-elixir": 1 }, {}, def.potions, "Fighter")).toEqual(notFor);
    expect(potionViolation({ "mana-elixir": 3 }, { "mana-elixir": 2 }, def.potions, null)).toEqual(notFor);
    expect(potionViolation({ "mana-elixir": 1 }, {}, def.potions, undefined)).toEqual(notFor);
    // The count may stay or fall, and the other potions still go through.
    expect(potionViolation({ "mana-elixir": 2, adrenaline: 3 }, { "mana-elixir": 2 }, def.potions, "Fighter")).toBeNull();
    expect(potionViolation({ "mana-elixir": 0 }, { "mana-elixir": 2 }, def.potions, null)).toBeNull();
    // A class that has it, and a potion for every class (onlyClasses empty).
    expect(potionViolation({ "mana-elixir": 1 }, {}, def.potions, "Cleric")).toBeNull();
    expect(potionViolation({ adrenaline: 2 }, {}, def.potions, null)).toBeNull();
    expect(potionViolation({ adrenaline: 2 }, {}, [{ ...byId("adrenaline"), onlyClasses: [] }], "Fighter")).toBeNull();
    // The class comes first: a raise past the cap of a potion the class lacks names the classes.
    expect(potionViolation({ "mana-elixir": 9 }, {}, def.potions, "Fighter")).toMatchObject({ reason: "potion_not_for_class" });
    // A potion the game no longer lists is for every class.
    expect(potionViolation({ gone: 3 }, {}, def.potions, null)).toBeNull();
  });

  it("resets every potion held on a change of class, and applies the new class's start", () => {
    expect(resetPotions({ elixir: 2, heal: 1 }, { heal: 2 })).toEqual({ elixir: 0, heal: 2 });
    expect(resetPotions({}, { heal: 2 })).toEqual({ heal: 2 });
  });
});
