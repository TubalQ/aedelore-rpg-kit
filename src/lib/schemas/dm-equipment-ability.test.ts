import { describe, expect, it } from "vitest";
import { ATTRIBUTE_NAMES } from "@/lib/domain/attributes";
import { CharacterDataSchema, DmEquipmentInputSchema, DmEquipmentSchema, DmGiveEquipmentSchema } from "./character";
import { CampaignBoxActionSchema } from "./campaign";
import { SessionDataSchema } from "./session";
import { STASH_EQUIPMENT_KEYS, StashContentSchema, StashEquipmentInputSchema } from "./stash";

// DM weapons name the attribute that adds to ATK. Reads keep whatever is
// stored (a bad value reads as none), writes accept only the system's attributes.

const attr = ATTRIBUTE_NAMES[0];
const weapon = (ability: unknown) => ({ name: "Moon Blade", type: "weapon", atkBonus: "+2", ability });

describe("DM equipment ability: reading", () => {
  it("keeps a stored attribute and reads a missing one as none", () => {
    expect(DmEquipmentSchema.parse(weapon(attr)).ability).toBe(attr);
    expect(DmEquipmentSchema.parse({ name: "Old Blade", type: "weapon" }).ability).toBeUndefined();
  });

  it("reads a broken value as none without dropping the equipment", () => {
    const data = CharacterDataSchema.parse({ dmEquipment: [weapon(5), weapon({ x: 1 })] });
    expect(data.dmEquipment).toHaveLength(2);
    expect(data.dmEquipment.map((e) => e.ability)).toEqual([undefined, undefined]);
  });

  it("is a field of the stash content, so session placements carry it", () => {
    expect(STASH_EQUIPMENT_KEYS).toContain("ability");
    const session = SessionDataSchema.parse({ equipment: [{ name: "Moon Blade", type: "weapon", ability: attr }, { name: "Old" }] });
    expect(session.equipment.map((e) => e.ability)).toEqual([attr, ""]);
  });
});

describe("DM equipment ability: writing", () => {
  it("accepts the system's attributes, a combination of them, none or nothing", () => {
    const combo = ATTRIBUTE_NAMES.slice(0, 2).join("/");
    for (const ok of [attr, combo, "", undefined]) {
      expect(DmEquipmentInputSchema.safeParse(weapon(ok)).success).toBe(true);
    }
  });

  it("refuses a name the system does not have and a value that is not a string", () => {
    expect(DmEquipmentInputSchema.safeParse(weapon("Strenght of Ten")).success).toBe(false);
    expect(DmEquipmentInputSchema.safeParse(weapon(`${attr}/Nope`)).success).toBe(false);
    expect(DmEquipmentInputSchema.safeParse(weapon(3)).success).toBe(false);
  });

  it("every write path for DM equipment uses the strict schema", () => {
    const bad = weapon("Nope");
    expect(DmGiveEquipmentSchema.safeParse({ characterId: 1, equipment: bad }).success).toBe(false);
    expect(StashContentSchema.safeParse({ kind: "equipment", data: bad }).success).toBe(false);
    expect(StashEquipmentInputSchema.safeParse(bad).success).toBe(false);
    expect(CampaignBoxActionSchema.safeParse({ action: "add", item: { kind: "equipment", equipment: bad } }).success).toBe(false);
    expect(DmGiveEquipmentSchema.safeParse({ characterId: 1, equipment: weapon(attr) }).success).toBe(true);
  });
});
