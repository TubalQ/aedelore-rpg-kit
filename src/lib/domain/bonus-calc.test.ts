import { describe, expect, it } from "vitest";
import { CharacterDataSchema } from "@/lib/schemas/character";
import { computeBonusSources } from "./bonus-calc";

// A piece of DM equipment gives its bonuses to one equipped copy only.

const base = (extra: Record<string, unknown>) =>
  CharacterDataSchema.parse({
    dmEquipment: [{ name: "Flame Blade", type: "weapon", bonuses: [{ stat: "Strength", value: 2 }] }],
    ...extra,
  });

const weapon = (name: string) => ({ name, type: "Sword", ability: "Strength", bonus: "+0", damage: "1d6", range: "1", break: "0" });

describe("DM equipment bonuses", () => {
  it("counts once for one copy", () => {
    const data = base({ equippedWeapons: [weapon("Flame Blade")] });
    expect(computeBonusSources("Strength", 0, data).equipment).toBe(2);
  });

  it("does not count again for copies the player named after it", () => {
    const data = base({ equippedWeapons: [weapon("Flame Blade"), weapon("Flame Blade"), weapon("Flame Blade (DM)")] });
    expect(computeBonusSources("Strength", 0, data).equipment).toBe(2);
  });

  it("counts twice when the DM handed out two", () => {
    const data = CharacterDataSchema.parse({
      dmEquipment: [
        { name: "Dagger", type: "weapon", bonuses: [{ stat: "Dexterity", value: 1 }] },
        { name: "Dagger", type: "weapon", bonuses: [{ stat: "Dexterity", value: 1 }] },
      ],
      equippedWeapons: [weapon("Dagger"), weapon("Dagger")],
    });
    expect(computeBonusSources("Dexterity", 0, data).equipment).toBe(2);
  });

  it("follows a renamed DM item by its stash id", () => {
    const data = CharacterDataSchema.parse({
      dmEquipment: [{ name: "Ember Blade", type: "weapon", stashId: 12, bonuses: [{ stat: "Strength", value: 2 }] }],
      equippedWeapons: [{ ...weapon("Flame Blade (DM)"), stashId: 12 }],
    });
    expect(computeBonusSources("Strength", 0, data).equipment).toBe(2);
  });
});

// Misc DM equipment (ring, necklace, trinket) counts while it is worn, up to
// the limit of its sort in the system data: 1 necklace, 2 rings, 2 trinkets.
describe("worn misc equipment", () => {
  const ring = (n: number, stashId?: number) => ({ name: `Ring ${n}`, type: "misc", wearSlot: "ring", stashId, bonuses: [{ stat: "Strength", value: 1 }] });
  const strength = (extra: Record<string, unknown>): number => computeBonusSources("Strength", 0, CharacterDataSchema.parse(extra)).equipment;

  it("gives nothing while it is only held", () => {
    expect(strength({ dmEquipment: [ring(1)] })).toBe(0);
  });

  it("counts while worn, by name or by stash id", () => {
    expect(strength({ dmEquipment: [ring(1)], wornItems: [{ name: "Ring 1" }] })).toBe(1);
    expect(strength({ dmEquipment: [ring(1, 7)], wornItems: [{ name: "renamed since", stashId: 7 }] })).toBe(1);
  });

  it("counts two rings, not a third", () => {
    const dmEquipment = [ring(1), ring(2), ring(3)];
    const wornItems = dmEquipment.map((e) => ({ name: e.name }));
    expect(strength({ dmEquipment, wornItems })).toBe(2);
  });

  it("keeps the limits per sort: one necklace beside two rings", () => {
    const necklace = (n: number) => ({ name: `Necklace ${n}`, type: "misc", wearSlot: "necklace", bonuses: [{ stat: "Strength", value: 5 }] });
    const dmEquipment = [ring(1), ring(2), necklace(1), necklace(2)];
    expect(strength({ dmEquipment, wornItems: dmEquipment.map((e) => ({ name: e.name })) })).toBe(7);
  });

  it("a misc item without a sort is worn as the last sort (trinket, two at once)", () => {
    const plain = (n: number) => ({ name: `Charm ${n}`, type: "misc", bonuses: [{ stat: "Strength", value: 1 }] });
    const dmEquipment = [plain(1), plain(2), plain(3)];
    expect(strength({ dmEquipment, wornItems: dmEquipment.map((e) => ({ name: e.name })) })).toBe(2);
  });

  it("the same item listed twice counts once", () => {
    expect(strength({ dmEquipment: [ring(1)], wornItems: [{ name: "Ring 1" }, { name: "Ring 1" }] })).toBe(1);
  });

  it("a worn reference to a weapon or armor piece gives nothing: those are equipped in their slot", () => {
    const dmEquipment = [{ name: "Flame Blade", type: "weapon", bonuses: [{ stat: "Strength", value: 2 }] }];
    expect(strength({ dmEquipment, wornItems: [{ name: "Flame Blade" }] })).toBe(0);
  });

  it("a worn reference to something the character no longer has gives nothing", () => {
    expect(strength({ dmEquipment: [], wornItems: [{ name: "Ring 1" }] })).toBe(0);
  });
});
