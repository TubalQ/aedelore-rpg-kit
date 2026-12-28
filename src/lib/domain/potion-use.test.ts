import { describe, expect, it } from "vitest";
import { potionData, potions as potionsSchema } from "@/lib/schemas/system-data";
import { CharacterDataSchema } from "@/lib/schemas/character";
import { computeUsePotion, potionCountsKept, potionHpDice, potionUseRefusal, type PotionData } from "./potions";
import type { ClassTransforms } from "./rest";
import { potionUseSummary } from "@/lib/character/potion-text";
import { translate, type TranslationKey } from "@/lib/i18n";

// The sheet's Use button: one potion taken, its HP roll and Arcana worked out
// up to the max, refused with none left, at 0 HP or in a form of the class.
// Test data: the kit has no Aedelore seed.

const healing: PotionData = { id: "healing", name: "Healing", effect: "1D10 HP.", start: 0, max: 3, use: { hpDice: "1D10" } };
const elixir: PotionData = { id: "elixir", name: "Elixir", effect: "10 Arcana.", start: 0, max: 4, use: { arcana: 10 } };
const poison: PotionData = { id: "poison", name: "Poison", effect: "Poisoned.", start: 1, max: 3 };
const forms: ClassTransforms = {
  forms: { Bear: { name: "Bear", icon: "", type: "replace", attributes: {}, skills: {}, hp: 20, block: 0, attack: { name: "Claw", damage: "1D6", atk: "+0", range: "" } } },
};
const char = (over: Record<string, unknown>) => CharacterDataSchema.parse({ hp: 5, maxHp: 10, arcana: 3, maxArcana: 20, potions: { healing: 2, elixir: 1, poison: 1 }, ...over });
const roll = (n: number) => () => n;

describe("computeUsePotion", () => {
  it("takes one and adds the HP roll up to the max", () => {
    const out = computeUsePotion(char({}), healing, undefined, roll(7));
    expect(out).toEqual({
      ok: true,
      changes: [{ field: "hp", from: 5, to: 10, dice: "1D10", rolled: 7, max: 10 }],
      patch: { potions: { healing: 1, elixir: 1, poison: 1 }, hp: 10 },
    });
  });

  it("adds Arcana up to the max, and lowers no value already above its max", () => {
    const out = computeUsePotion(char({ arcana: 15 }), elixir, undefined, roll(1));
    expect(out).toMatchObject({ ok: true, patch: { arcana: 20 }, changes: [{ field: "arcana", from: 15, to: 20 }] });
    const over = computeUsePotion(char({ hp: 12 }), healing, undefined, roll(4));
    expect(over).toMatchObject({ ok: true, changes: [], patch: { potions: { healing: 1 } } });
    expect(over.ok && "hp" in over.patch).toBe(false);
    const noArcana = computeUsePotion(char({ maxArcana: 0, arcana: 0 }), elixir, undefined, roll(1));
    expect(noArcana).toMatchObject({ ok: true, changes: [] });
  });

  it("only takes a potion without use", () => {
    expect(computeUsePotion(char({}), poison, undefined, roll(1))).toEqual({ ok: true, changes: [], patch: { potions: { healing: 2, elixir: 1, poison: 0 } } });
  });

  it("refuses with none left, at 0 HP and in a form of the class, and not for bleeding", () => {
    expect(computeUsePotion(char({ potions: { healing: 0 } }), healing, undefined, roll(1))).toEqual({ ok: false, refusal: "noneLeft" });
    expect(computeUsePotion(char({ hp: 0 }), healing, undefined, roll(1))).toEqual({ ok: false, refusal: "down" });
    const bear = char({ transformState: { active: "Bear", charges: 0, maxCharges: 2 } });
    expect(computeUsePotion(bear, healing, forms, roll(1))).toEqual({ ok: false, refusal: "transformed" });
    expect(potionUseRefusal(bear, healing, undefined)).toBeNull();
    expect(computeUsePotion(char({ bleed: 3 }), healing, undefined, roll(1)).ok).toBe(true);
  });
});

describe("the potion data's use block", () => {
  it("reads an HP roll and Arcana, empty or 0 as none, and refuses a roll it cannot read", () => {
    expect(potionData.safeParse({ ...healing, use: { hpDice: "2D6", arcana: 0 } }).success).toBe(true);
    expect(potionData.safeParse({ ...healing, use: { hpDice: "" } }).success).toBe(true);
    expect(potionData.safeParse({ ...healing, use: { hpDice: "lots" } }).success).toBe(false);
    expect(potionData.safeParse({ ...healing, use: { arcana: 1.5 } }).success).toBe(false);
    expect(potionsSchema.parse({ potions: [poison] }).potions[0]).not.toHaveProperty("use");
    expect(potionHpDice({ use: { hpDice: "" } })).toBeNull();
    expect(potionHpDice({ use: { hpDice: " 1d10 " } })).toBe("1d10");
  });
});

describe("potionCountsKept", () => {
  it("compares per potion: a map sent in part keeps what it does not hold", () => {
    expect(potionCountsKept({ healing: 2 }, { healing: 2, elixir: 1 }, null)).toBe(true);
    expect(potionCountsKept({ elixir: 0 }, {}, null)).toBe(true);
    expect(potionCountsKept({ healing: 3 }, { healing: 2 }, null)).toBe(false);
    expect(potionCountsKept({ healing: 1 }, { healing: 2 }, null)).toBe(false);
  });

  it("lets a new choice set each count to the class's start", () => {
    expect(potionCountsKept({ healing: 0, poison: 1 }, { healing: 2, poison: 0 }, { poison: 1 })).toBe(true);
    expect(potionCountsKept({ healing: 3 }, { healing: 2 }, { poison: 1 })).toBe(false);
  });
});

describe("potionUseSummary", () => {
  const t = (key: TranslationKey, vars?: Record<string, string | number>) => translate(key, "sv", vars);
  it("says what the drink gave, with the roll, or how many are left", () => {
    expect(potionUseSummary("Läkedryck", [{ field: "hp", from: 3, to: 10, dice: "1D10", rolled: 7, max: 10 }], 1, t)).toBe("Läkedryck: +7 HP (1D10: 7).");
    expect(potionUseSummary("Gift", [], 0, t)).toBe("Gift använd, 0 kvar.");
  });
});
