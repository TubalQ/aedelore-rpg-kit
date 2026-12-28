import { afterEach, describe, expect, it } from "vitest";
import { aboveMax, capGroupsAtMax, foodDieValue, getRules, mergeBounds, numberRanges, overXpCap, ruleRange, ruleViolation, startingFood } from "./rules";
import { POTION_COUNT_MAX } from "@/lib/schemas/character";
import { activeSystem } from "@/systems";
import { setSystem } from "@/systems/runtime";

const rules = activeSystem.rules;

afterEach(() => setSystem(activeSystem));

describe("getRules", () => {
  it("reads the live system's block, as edited", () => {
    expect(getRules()).toEqual(rules);
    setSystem({ ...activeSystem, rules: { ...rules, gold: { max: 5 } } });
    expect(getRules().gold.max).toBe(5);
  });
});

describe("food dice", () => {
  it("reads the size of a die as the data writes it", () => {
    expect(foodDieValue("1D6")).toBe(6);
    expect(foodDieValue("1d10")).toBe(10);
    expect(foodDieValue("D10")).toBe(10);
    expect(foodDieValue("lots")).toBeNull();
    expect(foodDieValue(undefined)).toBeNull();
  });

  it("starts with the larger allowed die, else 0", () => {
    expect(startingFood(["1D6", "1D10"], [0, 6, 10])).toBe(10);
    expect(startingFood(["1D6", undefined], [0, 6, 10])).toBe(6);
    expect(startingFood(["1D8"], [0, 6, 10])).toBe(0);
    expect(startingFood([undefined, undefined], [0, 6, 10])).toBe(0);
  });
});

describe("the ranges derived from the key policy", () => {
  it("equal the ranges written by hand before the policy", () => {
    expect(numberRanges(rules)).toEqual({
      willpower: { min: rules.willpower.min, max: rules.willpower.max },
      bleed: { min: 0, max: rules.bleed.max },
      weakened: { min: 0, max: rules.weakened.max },
      worthiness: { min: rules.worthiness.min, max: rules.worthiness.max },
      gold: { min: 0, max: rules.gold.max },
      silver: { min: 0, max: rules.gold.max },
      copper: { min: 0, max: rules.gold.max },
    });
  });

  it("are checked in the same order, so a patch with two values outside names the same one", () => {
    expect(Object.keys(numberRanges(rules))).toEqual(["willpower", "bleed", "weakened", "worthiness", "gold", "silver", "copper"]);
    expect(ruleViolation({ weakened: 99, willpower: 99 }, rules)).toMatchObject({ field: "willpower" });
  });

  it("give the merge the same bounds, and each potion's cap", () => {
    const potions = [
      { id: "heal", name: "Heal", effect: "", start: 0, max: 3 },
      { id: "open", name: "Open", effect: "", start: 0, max: 0 },
    ];
    expect(mergeBounds(rules, potions)).toEqual({
      ranges: numberRanges(rules),
      allowed: { food: rules.food.values },
      entries: { potions: { heal: 3, open: POTION_COUNT_MAX } },
    });
  });

  it("read each range from the block as edited", () => {
    const edited = { ...rules, willpower: { ...rules.willpower, min: 1, max: 5 }, gold: { max: 50 } };
    expect(ruleRange(edited, "willpower")).toEqual({ min: 1, max: 5 });
    expect(ruleRange(edited, "coin")).toEqual({ min: 0, max: 50 });
  });
});

describe("aboveMax: HP and arcana held at their max on a write", () => {
  it("refuses a value above the stored max, naming the field and its max", () => {
    expect(aboveMax({ hp: 25 }, { hp: 10, maxHp: 16 })).toEqual({ code: "valueAboveMax", field: "hp", max: 16, maxField: "maxHp" });
    expect(aboveMax({ arcana: 21 }, { arcana: 3, maxArcana: 20 })).toEqual({ code: "valueAboveMax", field: "arcana", max: 20, maxField: "maxArcana" });
    expect(aboveMax({ hp: 16, arcana: 20 }, { hp: 10, maxHp: 16, maxArcana: 20 })).toBeNull();
  });

  it("reads the max the write stores when it holds one (a transform, its revert)", () => {
    expect(aboveMax({ hp: 30, maxHp: 30 }, { hp: 10, maxHp: 16 })).toBeNull();
    expect(aboveMax({ hp: 12, maxHp: 16 }, { hp: 30, maxHp: 30 })).toBeNull();
    expect(aboveMax({ hp: 20, maxHp: 16 }, { hp: 10, maxHp: 30 })).toMatchObject({ code: "valueAboveMax", field: "hp", max: 16 });
  });

  it("has no max at 0, and lets a value already above the max stay or step down", () => {
    expect(aboveMax({ hp: 25 }, { hp: 0, maxHp: 0 })).toBeNull();
    expect(aboveMax({ arcana: 5 }, {})).toBeNull();
    expect(aboveMax({ hp: 24 }, { hp: 25, maxHp: 16 })).toBeNull();
    expect(aboveMax({ hp: 26 }, { hp: 25, maxHp: 16 })).toMatchObject({ field: "hp" });
  });

  it("refuses a max lowered below the stored value, naming the max so only it is dropped", () => {
    expect(aboveMax({ maxHp: 10 }, { hp: 16, maxHp: 16 })).toEqual({ code: "maxBelowValue", field: "maxHp", min: 16, valueField: "hp" });
    expect(aboveMax({ maxArcana: 2 }, { arcana: 5, maxArcana: 10 })).toMatchObject({ code: "maxBelowValue", field: "maxArcana", min: 5 });
    // A max first set (from 0, no max) below the value is refused too.
    expect(aboveMax({ maxHp: 16 }, { hp: 25, maxHp: 0 })).toMatchObject({ code: "maxBelowValue", field: "maxHp", min: 25 });
    // A value kept as it was does not let the max fall below it.
    expect(aboveMax({ hp: 16, maxHp: 10 }, { hp: 16, maxHp: 16 })).toMatchObject({ code: "maxBelowValue", field: "maxHp" });
    expect(aboveMax({ maxHp: 16 }, { hp: 10, maxHp: 20 })).toBeNull();
    expect(aboveMax({ maxHp: 0 }, { hp: 25, maxHp: 16 })).toBeNull();
  });

  it("lets a max rise towards a value stored above it, and not fall further", () => {
    expect(aboveMax({ maxHp: 20 }, { hp: 25, maxHp: 16 })).toBeNull();
    expect(aboveMax({ maxHp: 5 }, { hp: 25, maxHp: 16 })).toMatchObject({ code: "maxBelowValue", field: "maxHp", min: 25 });
  });
});

describe("capGroupsAtMax: a transform or its revert written as one", () => {
  it("stops the HP of a patch with transformState at the max it stores", () => {
    const revert = { transformState: { active: null }, hp: 25, maxHp: 16 };
    expect(capGroupsAtMax(revert, { hp: 10, maxHp: 10 })).toEqual({ ...revert, hp: 16 });
    expect(aboveMax(capGroupsAtMax(revert, { hp: 10, maxHp: 10 }), { hp: 10, maxHp: 10 })).toBeNull();
    expect(capGroupsAtMax({ transformState: {}, hp: 25 }, { maxHp: 16 })).toMatchObject({ hp: 16 });
  });

  it("leaves a plain HP edit, and a patch without a max, as they are", () => {
    expect(capGroupsAtMax({ hp: 25 }, { maxHp: 16 })).toEqual({ hp: 25 });
    expect(capGroupsAtMax({ transformState: {}, hp: 25, maxHp: 0 }, {})).toEqual({ transformState: {}, hp: 25, maxHp: 0 });
  });
});

describe("ruleViolation", () => {
  it("lets values within the block through, and fields it does not bound", () => {
    expect(ruleViolation({ willpower: 3, bleed: 6, weakened: 0, worthiness: -10, gold: 9999, food: 10, hp: 500 }, rules)).toBeNull();
    expect(ruleViolation({ equippedWeapons: [{}, {}, {}] }, rules)).toBeNull();
  });

  it("names the field and its range for a number outside", () => {
    expect(ruleViolation({ willpower: 4 }, rules)).toEqual({ code: "valueOutOfRange", field: "willpower", min: 0, max: 3 });
    expect(ruleViolation({ bleed: 7 }, rules)).toMatchObject({ field: "bleed", max: 6 });
    expect(ruleViolation({ weakened: 7 }, rules)).toMatchObject({ field: "weakened", max: 6 });
    expect(ruleViolation({ worthiness: -11 }, rules)).toMatchObject({ field: "worthiness", min: -10 });
    expect(ruleViolation({ worthiness: 11 }, rules)).toMatchObject({ field: "worthiness", max: 10 });
    expect(ruleViolation({ gold: 10000 }, rules)).toMatchObject({ field: "gold", max: 9999 });
  });

  it("holds silver and copper to the coin cap too", () => {
    expect(ruleViolation({ gold: 9999, silver: 9999, copper: 9999 }, rules)).toBeNull();
    expect(ruleViolation({ silver: 10000 }, rules)).toEqual({ code: "valueOutOfRange", field: "silver", min: 0, max: 9999 });
    expect(ruleViolation({ copper: 10000 }, { ...rules, gold: { max: 10000 } })).toBeNull();
    expect(ruleViolation({ copper: -1 }, rules)).toMatchObject({ field: "copper", min: 0 });
  });

  it("refuses food outside the die values, and a fourth weapon", () => {
    expect(ruleViolation({ food: 7 }, rules)).toEqual({ code: "valueNotAllowed", field: "food", values: [0, 6, 10] });
    expect(ruleViolation({ equippedWeapons: [{}, {}, {}, {}] }, rules)).toEqual({ code: "tooManyWeapons", field: "equippedWeapons", max: 3 });
  });

  it("follows the block as edited", () => {
    const edited = { ...rules, gold: { max: 100 }, food: { values: [0, 4] } };
    expect(ruleViolation({ gold: 101 }, edited)).toMatchObject({ field: "gold", max: 100 });
    expect(ruleViolation({ food: 4 }, edited)).toBeNull();
  });
});

describe("overXpCap", () => {
  it("names the first field XP would raise above the cap", () => {
    expect(overXpCap({ Strength: 9 }, { Strength: 1 }, 10)).toBeNull();
    expect(overXpCap({ Strength: 9 }, { Strength: 2 }, 10)).toBe("Strength");
    expect(overXpCap({}, { Luck: 11 }, 10)).toBe("Luck");
    expect(overXpCap({ Strength: 12 }, { Strength: 0 }, 10)).toBeNull();
  });
});
