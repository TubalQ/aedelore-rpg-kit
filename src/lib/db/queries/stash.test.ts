import { describe, expect, it, vi } from "vitest";

// The DB client is not needed for the pure hydration functions.
vi.mock("@/lib/db/client", () => ({ db: {} }));

import { characterStashIds, hydrateCharacterData, hydrateSessionData, type StashMap } from "./stash";
import { SessionDataSchema } from "@/lib/schemas/session";
import { CharacterDataSchema } from "@/lib/schemas/character";
import { computeBonusSources, equippedWeaponAtk } from "@/lib/domain/bonus-calc";
import { ATTRIBUTE_NAMES, getModifier } from "@/lib/domain/attributes";

const stash: StashMap = new Map([
  [1, { id: 1, kind: "quest", data: { name: "Bothvars Flodkarta", description: "Ny beskrivning" } }],
  [2, { id: 2, kind: "equipment", data: { name: "Shadowblade", type: "weapon", damage: "2d6", bonuses: [{ stat: "Stealth", value: 2 }] } }],
]);

describe("stash hydration", () => {
  it("overlays stash content on session placements, keeps placement fields", () => {
    const data = SessionDataSchema.parse({
      items: [{ stashId: 1, name: "Gammalt namn", description: "gammal", found: true, givenTo: "Tor", plannedLocation: "Pråmen" }],
      equipment: [{ stashId: 2, name: "Shadowblade", damage: "1d4", visibleTo: "dm", notes: "under bänken" }],
    });
    const out = hydrateSessionData(data, stash);
    expect(out.items[0]).toMatchObject({ name: "Bothvars Flodkarta", description: "Ny beskrivning", found: true, givenTo: ["Tor"], plannedLocation: "Pråmen" });
    expect(out.equipment[0]).toMatchObject({ damage: "2d6", visibleTo: "dm", notes: "under bänken", stashId: 2 });
  });

  it("leaves unlinked entries and missing stash rows as they are", () => {
    const data = SessionDataSchema.parse({ items: [{ name: "Lös lapp" }, { stashId: 99, name: "Borttagen" }] });
    expect(hydrateSessionData(data, stash).items.map((i) => i.name)).toEqual(["Lös lapp", "Borttagen"]);
  });

  it("shows an NPC's shared name, role and description in every placement, and keeps what is per session", () => {
    const npcs: StashMap = new Map([[5, { id: 5, kind: "npc", data: { name: "Färjkarlen Oda", role: "Färjkarl", description: "Tar betalt i silver" } }]]);
    const data = SessionDataSchema.parse({
      npcs: [
        { stashId: 5, name: "Färjkarlen", role: "", description: "gammal text", disposition: "vänlig", plannedLocation: "Kajen", status: "used", day: "2" },
        { stashId: 5, name: "Färjkarlen", disposition: "fientlig", plannedLocation: "Bron" },
        { name: "Lös vakt", role: "Vakt" },
      ],
    });
    const out = hydrateSessionData(data, npcs).npcs;
    expect(out[0]).toMatchObject({ name: "Färjkarlen Oda", role: "Färjkarl", description: "Tar betalt i silver", disposition: "vänlig", plannedLocation: "Kajen", status: "used", day: "2" });
    expect(out[1]).toMatchObject({ name: "Färjkarlen Oda", disposition: "fientlig", plannedLocation: "Bron" });
    expect(out[2]).toMatchObject({ name: "Lös vakt", role: "Vakt", stashId: null });
  });

  it("leaves an NPC whose name is being retyped as typed, and an NPC linked to a non-NPC entry as stored", () => {
    const data = SessionDataSchema.parse({ npcs: [{ stashId: 1, name: "Vakten" }, { stashId: 1, name: "", role: "x" }] });
    expect(hydrateSessionData(data, stash).npcs.map((n) => n.name)).toEqual(["Vakten", ""]);
  });

  it("gives held equipment the current stash bonuses, even when equipped earlier", () => {
    const data = CharacterDataSchema.parse({
      dmEquipment: [{ stashId: 2, name: "Shadowblade", type: "weapon", bonuses: [{ stat: "Stealth", value: 1 }], hp: 3 }],
      equippedWeapons: [{ name: "Shadowblade", damage: "2d6", bonus: "+0", range: "1", break: 0, bonuses: [{ stat: "Stealth", value: 1 }] }],
    });
    const hydrated = hydrateCharacterData(data, stash);
    expect(hydrated.dmEquipment[0]).toMatchObject({ bonuses: [{ stat: "Stealth", value: 2 }], hp: 3, stashId: 2 });
    expect(computeBonusSources("Stealth", 0, hydrated).equipment).toBe(2);
  });

  it("the ATK attribute the DM sets in the stash reaches a weapon equipped before", () => {
    const attr = ATTRIBUTE_NAMES[0];
    const withAbility: StashMap = new Map([
      [3, { id: 3, kind: "equipment", data: { name: "Moon Blade", type: "weapon", atkBonus: "+2", ability: attr } }],
    ]);
    const data = CharacterDataSchema.parse({
      attributes: { [attr]: 4 },
      dmEquipment: [{ stashId: 3, name: "Moon Blade", type: "weapon", atkBonus: "+2" }],
      equippedWeapons: [{ name: "Moon Blade (DM)", damage: "1d6", bonus: "+2", range: "1", break: 0, stashId: 3 }],
    });
    expect(equippedWeaponAtk(data.equippedWeapons[0], data)).toBe(2);
    const hydrated = hydrateCharacterData(data, withAbility);
    expect(hydrated.dmEquipment[0].ability).toBe(attr);
    expect(equippedWeaponAtk(hydrated.equippedWeapons[0], hydrated)).toBe(2 + getModifier(4));
  });

  it("a worn DM helmet and shield show their copy's HP, the one the player changed", () => {
    const worn: StashMap = new Map([
      [4, { id: 4, kind: "equipment", data: { name: "Tower Shield", type: "shield", ac: 3, hp: 8, maxHp: 8 } }],
      [5, { id: 5, kind: "equipment", data: { name: "Iron Helm", type: "armor", bodypart: "head", ac: 1, hp: 10, maxHp: 10 } }],
      [6, { id: 6, kind: "equipment", data: { name: "Spare Helm", type: "armor", bodypart: "head", ac: 1, hp: 10, maxHp: 10 } }],
    ]);
    const data = CharacterDataSchema.parse({
      dmEquipment: [
        { stashId: 4, name: "Tower Shield", type: "shield", hp: 8, maxHp: 8 },
        { stashId: 5, name: "Iron Helm", type: "armor", bodypart: "head", hp: 10, maxHp: 10 },
        { stashId: 6, name: "Spare Helm", type: "armor", bodypart: "head", hp: 7, maxHp: 10 },
      ],
      equippedArmor: [{ name: "Iron Helm (DM)", bodypart: "head", ac: 1, hp: 9, maxHp: 10, stashId: 5 }],
      equippedShield: { name: "Tower Shield (DM)", ac: 3, hp: 6, maxHp: 8, damage: "1d6", stashId: 4 },
    });
    for (const out of [hydrateCharacterData(data, worn), hydrateCharacterData(data, new Map())]) {
      expect(out.dmEquipment.map((e) => e.hp)).toEqual([6, 9, 7]);
      expect(out.equippedArmor[0].hp).toBe(9);
      expect(out.equippedShield?.hp).toBe(6);
    }
  });

  it("a session placement shows the stash entry's ATK attribute", () => {
    const withAbility: StashMap = new Map([
      [3, { id: 3, kind: "equipment", data: { name: "Moon Blade", type: "weapon", ability: ATTRIBUTE_NAMES[0] } }],
    ]);
    const data = SessionDataSchema.parse({ equipment: [{ stashId: 3, name: "Moon Blade", type: "weapon" }] });
    expect(hydrateSessionData(data, withAbility).equipment[0].ability).toBe(ATTRIBUTE_NAMES[0]);
  });

  it("hydrates a sheet from only the entries characterStashIds names as from the whole stash", () => {
    const whole: StashMap = new Map([
      ...stash,
      [3, { id: 3, kind: "quest", data: { name: "Archived Letter", description: "Now sealed" } }],
      [4, { id: 4, kind: "equipment", data: { name: "Tower Shield", type: "shield", hp: 9 } }],
      [5, { id: 5, kind: "equipment", data: { name: "Mail Coat", type: "armor" } }],
      [6, { id: 6, kind: "npc", data: { name: "Unrelated Guard", description: "x".repeat(1000) } }],
      [7, { id: 7, kind: "quest", data: { name: "Held by someone else" } }],
    ]);
    const data = CharacterDataSchema.parse({
      questItems: [{ stashId: 1, name: "Old map", description: "old" }, { name: "Loose note" }],
      questItemsArchived: [{ stashId: 3, name: "Letter", description: "old" }],
      dmEquipment: [{ stashId: 2, name: "Shadowblade", type: "weapon", hp: 3 }, { stashId: 4, name: "Shield", type: "shield" }, { stashId: 99, name: "Deleted" }],
      equippedWeapons: [{ name: "Shadowblade (DM)", damage: "2d6", bonus: "+0", range: "1", break: 0, stashId: 2 }],
      equippedArmor: [{ name: "Old Coat (DM)", stashId: 5 }],
      equippedShield: { name: "Shield (DM)", stashId: 4 },
    });
    const ids = characterStashIds(data);
    expect([...ids].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 99]);
    const only: StashMap = new Map([...whole].filter(([id]) => ids.includes(id)));
    expect(only.size).toBe(5);
    expect(hydrateCharacterData(data, only)).toEqual(hydrateCharacterData(data, whole));
    expect(hydrateCharacterData(data, only).equippedArmor[0].name).toBe("Mail Coat (DM)");
  });

  it("rebuilds an equipped DM copy from the item as the stash has it now, keeping the holder's HP and body part", () => {
    const changed: StashMap = new Map([
      [5, { id: 5, kind: "equipment", data: { name: "Storm Helm", type: "armor", bodypart: "head", ac: 2, maxHp: 10, bonuses: [{ stat: "Perception", value: 2 }] } }],
      [2, { id: 2, kind: "equipment", data: { name: "Shadowblade", type: "weapon", damage: "2d8", atkBonus: "+1", bonuses: [{ stat: "Stealth", value: 3 }] } }],
      [4, { id: 4, kind: "equipment", data: { name: "Tower Shield", type: "shield", ac: 12, maxHp: 9, bonuses: [{ stat: "Athletics", value: 1 }] } }],
    ]);
    const data = CharacterDataSchema.parse({
      dmEquipment: [
        { stashId: 5, name: "Helm", type: "armor", bodypart: "head", ac: 1, maxHp: 10, hp: 7, bonuses: [{ stat: "Perception", value: 1 }] },
        { stashId: 2, name: "Shadowblade", type: "weapon", damage: "2d6", bonuses: [{ stat: "Stealth", value: 1 }] },
        { stashId: 4, name: "Shield", type: "shield", ac: 10, maxHp: 9, hp: 4 },
      ],
      equippedArmor: [{ name: "Helm (DM)", bodypart: "head", ac: 1, hp: 7, maxHp: 10, bonuses: [{ stat: "Perception", value: 1 }], stashId: 5 }],
      equippedWeapons: [{ name: "Shadowblade (DM)", damage: "2d6", bonus: "+0", range: "1", break: 0, bonuses: [{ stat: "Stealth", value: 1 }], stashId: 2 }],
      equippedShield: { name: "Shield (DM)", ac: 10, hp: 4, maxHp: 9, bonuses: [], stashId: 4 },
    });
    const out = hydrateCharacterData(data, changed);
    expect(out.equippedArmor[0]).toMatchObject({ name: "Storm Helm (DM)", bodypart: "head", ac: 2, hp: 7, maxHp: 10, bonuses: [{ stat: "Perception", value: 2 }], stashId: 5 });
    expect(out.equippedWeapons[0]).toMatchObject({ name: "Shadowblade (DM)", damage: "2d8", bonus: "+1", bonuses: [{ stat: "Stealth", value: 3 }], stashId: 2 });
    expect(out.equippedShield).toMatchObject({ name: "Tower Shield (DM)", ac: 12, hp: 4, bonuses: [{ stat: "Athletics", value: 1 }], stashId: 4 });
  });

  it("names no entries for a sheet that holds none", () => {
    expect(characterStashIds(CharacterDataSchema.parse({ questItems: [{ name: "Loose note" }] }))).toEqual([]);
  });
});
