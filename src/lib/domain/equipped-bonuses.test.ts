import { describe, expect, it } from "vitest";
import { CharacterDataSchema } from "@/lib/schemas/character";
import { computeBonusSources } from "./bonus-calc";
import { keepBackedBonuses } from "./equipped-bonuses";

// A player wrote bonuses into an equipped copy and got them counted.

const dm = [{ name: "Flame Blade", stashId: 12, bonuses: [{ stat: "Strength", value: 2 }] }];
const copy = (name: string, extra: Record<string, unknown> = {}) => ({ name, damage: "1d6", bonus: "", range: "", break: 0, ...extra });

describe("keepBackedBonuses", () => {
  it("removes bonuses from a copy no DM equipment stands behind", () => {
    const patch = keepBackedBonuses({ equippedWeapons: [copy("Testklinga", { bonuses: [{ stat: "Strength", value: 50 }] })] }, dm);
    expect(patch.equippedWeapons).toEqual([copy("Testklinga")]);
  });

  it("sets a backed copy's bonuses to the DM equipment's, whatever the save says", () => {
    const patch = keepBackedBonuses({ equippedWeapons: [copy("Flame Blade (DM)", { bonuses: [{ stat: "Strength", value: 50 }] })] }, dm);
    expect(patch.equippedWeapons).toEqual([copy("Flame Blade (DM)", { bonuses: dm[0].bonuses })]);
  });

  it("finds the DM equipment by stash id after a rename", () => {
    const patch = keepBackedBonuses({ equippedShield: { name: "Old name", stashId: 12, bonuses: [] } }, dm);
    expect(patch.equippedShield).toEqual({ name: "Old name", stashId: 12, bonuses: dm[0].bonuses });
  });

  it("leaves copies without bonuses and other keys alone", () => {
    const patch = { equippedArmor: [{ name: "Leather", ac: 1 }], hp: 5 };
    expect(keepBackedBonuses(patch, dm)).toEqual(patch);
  });
});

describe("bonuses of an equipped copy without DM equipment", () => {
  it("count for nothing", () => {
    const data = CharacterDataSchema.parse({ equippedWeapons: [copy("Testklinga", { bonuses: [{ stat: "Strength", value: 50 }] })] });
    expect(computeBonusSources("Strength", 0, data).equipment).toBe(0);
  });
});
