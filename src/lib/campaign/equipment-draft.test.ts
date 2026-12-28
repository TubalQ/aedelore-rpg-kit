import { describe, expect, it } from "vitest";
import { BODY_PARTS } from "@/lib/domain/armor";
import { getWearSlots } from "@/lib/domain/wear-slots";
import {
  armorPick,
  clearedDraft,
  draftFrom,
  equipmentFromDraft,
  shieldPick,
  weaponPick,
  type DmEquipmentDraft,
} from "./equipment-draft";

const weapon = { name: "Test Sword", type: "Melee", subtype: "", ability: "Strength", bonus: "+1", damage: "1d8", range: "1", break: 3 };
const armor = { name: "Test Coat", bodypart: "body", type: "Light", hp: 4, ac: 2, disadvantage: "-1 Stl" };
const shield = { name: "Test Shield", hp: 6, ac: 1, damage: "1d4", disadvantage: null };

function draft(patch: Partial<DmEquipmentDraft>): DmEquipmentDraft {
  return { ...draftFrom(), ...patch };
}

describe("draftFrom", () => {
  it("starts a new piece as a common weapon on the first body part", () => {
    const d = draftFrom();
    expect(d.name).toBe("");
    expect(d.type).toBe("weapon");
    expect(d.rarity).toBe("common");
    expect(d.bodypart).toBe(BODY_PARTS[0]);
    expect(d.ac).toBe("");
    expect(d.hp).toBe("");
    expect(d.bonuses).toEqual([]);
  });

  it("starts from a piece being edited, with its numbers as text and its most HP", () => {
    const d = draftFrom({ name: "Coat", type: "armor", ac: 2, hp: 3, maxHp: 5, bodypart: "legs" });
    expect(d).toMatchObject({ name: "Coat", type: "armor", ac: "2", hp: "5", bodypart: "legs" });
  });

  it("falls back to the HP when there is no most HP", () => {
    expect(draftFrom({ name: "Coat", type: "armor", hp: 3 }).hp).toBe("3");
  });

  it("keeps a known worn sort and reads an unknown or missing one as the system's last", () => {
    const slots = getWearSlots();
    const last = slots[slots.length - 1]?.name ?? "";
    if (slots[0]) expect(draftFrom({ name: "Ring", type: "misc", wearSlot: slots[0].name }).wearSlot).toBe(slots[0].name);
    expect(draftFrom({ name: "Ring", type: "misc", wearSlot: "no-such-sort" }).wearSlot).toBe(last);
    expect(draftFrom().wearSlot).toBe(last);
  });
});

describe("clearedDraft", () => {
  it("empties every field but the worn sort", () => {
    const cleared = clearedDraft(draft({ name: "Ring", type: "misc", rarity: "rare", wearSlot: "ring", advantage: "+1 Stealth" }));
    expect(cleared).toEqual({ ...draftFrom(), wearSlot: "ring" });
  });
});

describe("base picks", () => {
  it("a weapon fills its values and the name only when none is typed", () => {
    expect(weaponPick(draft({}), weapon)).toEqual({ damage: "1d8", atkBonus: "+1", ability: "Strength", range: "1", breakVal: "3", name: "Test Sword" });
    expect(weaponPick(draft({ name: "Mine" }), weapon)).not.toHaveProperty("name");
    expect(weaponPick(draft({ name: "  " }), weapon).name).toBe("Test Sword");
  });

  it("an armor fills body part, AC, HP and disadvantage", () => {
    expect(armorPick(draft({}), armor)).toEqual({ bodypart: "body", ac: "2", hp: "4", disadvantage: "-1 Stl", name: "Test Coat" });
    expect(armorPick(draft({ name: "Mine" }), armor)).not.toHaveProperty("name");
  });

  it("a shield fills AC, HP, damage and an empty disadvantage for none", () => {
    expect(shieldPick(draft({}), shield)).toEqual({ ac: "1", hp: "6", damage: "1d4", disadvantage: "", name: "Test Shield" });
  });
});

describe("equipmentFromDraft", () => {
  it("gives nothing without a name", () => {
    expect(equipmentFromDraft(draft({ name: "  " }))).toBeNull();
  });

  it("gives a weapon only the weapon's fields, trimmed, and leaves empty ones out", () => {
    const piece = equipmentFromDraft(draft({
      name: " Blade ", baseWeapon: "Test Sword", damage: "1d8", atkBonus: " +1 ", ability: "Strength", range: " ", breakVal: "3",
      ac: "2", hp: "4", disadvantage: "-1 Stl", advantage: "+1 Stealth", wearSlot: "ring",
    }));
    expect(piece).toEqual({
      name: "Blade", type: "weapon", rarity: "common", baseWeapon: "Test Sword", damage: "1d8", atkBonus: "+1",
      ability: "Strength", breakVal: "3", advantage: "+1 Stealth",
    });
  });

  it("gives armor its body part, numbers, HP as most HP, and disadvantage", () => {
    const piece = equipmentFromDraft(draft({ name: "Coat", type: "armor", baseArmor: "Test Coat", bodypart: "body", ac: "2", hp: "4", disadvantage: "-1 Stl", damage: "1d8", advantage: "+1 Stealth" }));
    expect(piece).toEqual({ name: "Coat", type: "armor", rarity: "common", baseArmor: "Test Coat", bodypart: "body", ac: 2, hp: 4, maxHp: 4, disadvantage: "-1 Stl" });
  });

  it("gives a shield its damage and no body part", () => {
    const piece = equipmentFromDraft(draft({ name: "Board", type: "shield", damage: "1d4", ac: "1", hp: "" }));
    expect(piece).toEqual({ name: "Board", type: "shield", rarity: "common", damage: "1d4", ac: 1 });
  });

  it("gives a misc piece its worn sort and advantage", () => {
    const piece = equipmentFromDraft(draft({ name: "Ring", type: "misc", wearSlot: "ring", advantage: "+1 Stealth", damage: "1d4" }));
    expect(piece).toEqual({ name: "Ring", type: "misc", rarity: "common", wearSlot: "ring", advantage: "+1 Stealth" });
  });

  it("keeps the bonuses that name a stat, and none when no bonus does", () => {
    const bonuses = [{ stat: "Strength", value: 1 }, { stat: " ", value: 2 }];
    expect(equipmentFromDraft(draft({ name: "Ring", type: "misc", bonuses }))?.bonuses).toEqual([{ stat: "Strength", value: 1 }]);
    expect(equipmentFromDraft(draft({ name: "Ring", type: "misc", bonuses: [{ stat: "", value: 1 }] }))?.bonuses).toBeUndefined();
  });

  it("keeps a special effect and description for every type", () => {
    const piece = equipmentFromDraft(draft({ name: "Ring", type: "misc", specialEffect: " Glows ", description: " Old " }));
    expect(piece).toMatchObject({ specialEffect: "Glows", description: "Old" });
  });
});
