import { describe, expect, it } from "vitest";
import { heldStashId, holdsEntry, keepHeldQuestItems, matchesHeld, takeBackPatch } from "./holdings";

describe("matchesHeld", () => {
  it("matches on stash id, also after the entry was renamed in the stash", () => {
    expect(matchesHeld({ name: "Old name", stashId: 7 }, { stashId: 7, name: "New name" })).toBe(true);
  });

  it("does not match another stash entry with the same name", () => {
    expect(matchesHeld({ name: "Sword", stashId: 8 }, { stashId: 7, name: "Sword" })).toBe(false);
  });

  it("matches a row from before stash ids on its name", () => {
    expect(matchesHeld({ name: "Sword" }, { stashId: 7, name: "Sword" })).toBe(true);
    expect(matchesHeld({ name: "Sword" }, { name: "Sword" })).toBe(true);
    expect(matchesHeld({ name: "Shield" }, { name: "Sword" })).toBe(false);
  });
});

describe("takeBackPatch for quest items", () => {
  const data = {
    questItems: [{ name: "Map", stashId: 1 }, { name: "Key", stashId: 2 }],
    questItemsArchived: [{ name: "Map", stashId: 1 }, { name: "Letter", stashId: 3 }],
  };

  it("removes the entry from the active and the archived list", () => {
    expect(takeBackPatch(data, "quest", { stashId: 1, name: "Map" })).toEqual({
      questItems: [{ name: "Key", stashId: 2 }],
      questItemsArchived: [{ name: "Letter", stashId: 3 }],
    });
  });

  it("only patches the lists that change", () => {
    expect(takeBackPatch(data, "quest", { stashId: 3, name: "Letter" })).toEqual({
      questItemsArchived: [{ name: "Map", stashId: 1 }],
    });
  });

  it("is null when the character does not hold it", () => {
    expect(takeBackPatch(data, "quest", { stashId: 9, name: "Ring" })).toBeNull();
    expect(holdsEntry(data, "quest", { stashId: 9, name: "Ring" })).toBe(false);
    expect(holdsEntry(data, "quest", { stashId: 3, name: "Letter" })).toBe(true);
  });

  it("copes with missing or broken lists", () => {
    expect(takeBackPatch({ questItems: "nope" }, "quest", { name: "Map" })).toBeNull();
    expect(takeBackPatch({}, "quest", { name: "Map" })).toBeNull();
  });
});

describe("takeBackPatch for equipment", () => {
  const base = {
    dmEquipment: [{ name: "Frost Blade", stashId: 5 }, { name: "Plate", stashId: 6 }],
    equippedWeapons: [{ name: "Frost Blade (DM)" }, { name: "Dagger" }],
    equippedArmor: [{ name: "Plate (DM)", bodypart: "chest" }],
    equippedShield: null,
  };

  it("removes the equipment and the equipped copy, so its bonuses stop", () => {
    expect(takeBackPatch(base, "equipment", { stashId: 5, name: "Frost Blade" })).toEqual({
      dmEquipment: [{ name: "Plate", stashId: 6 }],
      equippedWeapons: [{ name: "Dagger" }],
    });
  });

  it("finds the equipped copy under the name the character's row had, after a rename in the stash", () => {
    expect(takeBackPatch(base, "equipment", { stashId: 6, name: "Mithril Plate" })).toEqual({
      dmEquipment: [{ name: "Frost Blade", stashId: 5 }],
      equippedArmor: [],
    });
  });

  it("empties the shield slot when the shield is taken back", () => {
    const data = { dmEquipment: [{ name: "Aegis", stashId: 9 }], equippedShield: { name: "Aegis (DM)" } };
    expect(takeBackPatch(data, "equipment", { stashId: 9, name: "Aegis" })).toEqual({
      dmEquipment: [],
      equippedShield: null,
    });
  });

  it("leaves the player's own gear with a similar name alone", () => {
    const data = { dmEquipment: [{ name: "Aegis", stashId: 9 }], equippedShield: { name: "Aegis" } };
    expect(takeBackPatch(data, "equipment", { stashId: 9, name: "Aegis" })).toEqual({ dmEquipment: [] });
  });

  it("leaves the equipped copy of another entry with the same name", () => {
    const data = {
      dmEquipment: [{ name: "Sword", stashId: 5 }, { name: "Sword", stashId: 7 }],
      equippedWeapons: [{ name: "Sword (DM)", stashId: 7 }],
    };
    expect(takeBackPatch(data, "equipment", { stashId: 5, name: "Sword" })).toEqual({
      dmEquipment: [{ name: "Sword", stashId: 7 }],
    });
    expect(takeBackPatch(data, "equipment", { stashId: 7, name: "Sword" })).toEqual({
      dmEquipment: [{ name: "Sword", stashId: 5 }],
      equippedWeapons: [],
    });
  });

  it("finds a copy with a stash id after the copy's name went stale", () => {
    const data = { dmEquipment: [{ name: "Aegis", stashId: 9 }], equippedShield: { name: "Old Aegis (DM)", stashId: 9 } };
    expect(takeBackPatch(data, "equipment", { stashId: 9, name: "Aegis" })).toEqual({ dmEquipment: [], equippedShield: null });
  });

  it("removes the copy from the weapons a wildshape set aside, so Revert does not bring it back", () => {
    const data = {
      dmEquipment: [{ name: "Frost Blade", stashId: 5 }, { name: "Spear", stashId: 8 }],
      equippedWeapons: [{ name: "Bite", damage: "1d6" }],
      transformState: {
        active: "wolf",
        charges: 1,
        maxCharges: 2,
        originalData: {
          hp: 12,
          maxHp: 14,
          equippedWeapons: [
            { name: "Frost Blade (DM)", damage: "1d8", stashId: 5 },
            { name: "Spear (DM)", stashId: 8 },
            { name: "Dagger" },
          ],
        },
      },
    };
    expect(takeBackPatch(data, "equipment", { stashId: 5, name: "Frost Blade" })).toEqual({
      dmEquipment: [{ name: "Spear", stashId: 8 }],
      // Written whole: everything else in the state stays as stored.
      transformState: {
        active: "wolf",
        charges: 1,
        maxCharges: 2,
        originalData: { hp: 12, maxHp: 14, equippedWeapons: [{ name: "Spear (DM)", stashId: 8 }, { name: "Dagger" }] },
      },
    });
  });

  it("leaves transformState out of the patch when nothing set aside is a copy of the entry", () => {
    const data = {
      dmEquipment: [{ name: "Frost Blade", stashId: 5 }],
      transformState: { active: null, charges: 2, maxCharges: 2, originalData: {} },
    };
    expect(takeBackPatch(data, "equipment", { stashId: 5, name: "Frost Blade" })).toEqual({ dmEquipment: [] });
    const aside = { ...data, transformState: { ...data.transformState, active: "wolf", originalData: { equippedWeapons: [{ name: "Dagger" }] } } };
    expect(takeBackPatch(aside, "equipment", { stashId: 5, name: "Frost Blade" })).toEqual({ dmEquipment: [] });
  });

  it("is null when the character does not hold it, even if a copy is equipped", () => {
    expect(takeBackPatch({ equippedWeapons: [{ name: "Frost Blade (DM)" }] }, "equipment", { stashId: 5, name: "Frost Blade" })).toBeNull();
  });
});

describe("keepHeldQuestItems (a player's own save)", () => {
  const current = {
    questItems: [{ name: "Map", description: "", stashId: 1 }],
    questItemsArchived: [{ name: "Key", description: "", stashId: 2 }],
  };

  it("lets the player archive and restore what they hold", () => {
    const patch = {
      questItems: [{ name: "Key", description: "", stashId: 2 }],
      questItemsArchived: [{ name: "Map", description: "", stashId: 1 }],
    };
    expect(keepHeldQuestItems(current, patch)).toEqual({ patch, dropped: 0 });
  });

  it("drops a stash id the character does not hold, so the DM's prepared item never shows", () => {
    const out = keepHeldQuestItems(current, { questItems: [{ name: "Map", description: "", stashId: 1 }, { name: "x", description: "", stashId: 9 }] });
    expect(out.patch.questItems).toEqual([{ name: "Map", description: "", stashId: 1 }]);
    expect(out.dropped).toBe(1);
  });

  it("does not let a held name carry an unheld stash id in", () => {
    const legacy = { questItems: [{ name: "Letter", description: "" }] };
    const out = keepHeldQuestItems(legacy, { questItems: [{ name: "Letter", description: "", stashId: 9 }] });
    expect(out.patch.questItems).toEqual([]);
  });

  it("drops items the player made up, and items the DM has taken back", () => {
    const out = keepHeldQuestItems({ questItems: [] }, { questItems: [{ name: "Gold", description: "" }, { name: "Map", description: "", stashId: 1 }] });
    expect(out.patch.questItems).toEqual([]);
    expect(out.dropped).toBe(2);
  });

  it("leaves the rest of the save alone", () => {
    expect(keepHeldQuestItems(current, { hp: 3 })).toEqual({ patch: { hp: 3 }, dropped: 0 });
  });
});

describe("takeBackPatch for a worn misc item", () => {
  const ring = (name: string, stashId?: number) => ({ name, type: "misc", wearSlot: "ring", ...(stashId ? { stashId } : {}) });

  it("drops the worn reference, so the item is not worn again when it is handed back", () => {
    const data = { dmEquipment: [ring("Ring A", 1), ring("Ring B", 2)], wornItems: [{ name: "Ring A", stashId: 1 }, { name: "Ring B", stashId: 2 }] };
    expect(takeBackPatch(data, "equipment", { stashId: 2, name: "Ring B" })).toEqual({
      dmEquipment: [ring("Ring A", 1)],
      wornItems: [{ name: "Ring A", stashId: 1 }],
    });
  });

  it("drops a reference by name, but not while another item of that name is still held", () => {
    const one = { dmEquipment: [ring("Charm")], wornItems: [{ name: "Charm" }] };
    expect(takeBackPatch(one, "equipment", { name: "Charm" })?.wornItems).toEqual([]);
    const two = { dmEquipment: [ring("Charm", 5), ring("Charm", 6)], wornItems: [{ name: "Charm" }] };
    expect(takeBackPatch(two, "equipment", { stashId: 5, name: "Charm" })?.wornItems).toBeUndefined();
  });

  it("leaves wornItems out of the patch when nothing worn is taken", () => {
    const data = { dmEquipment: [ring("Ring A", 1)], wornItems: [] };
    expect(takeBackPatch(data, "equipment", { stashId: 1, name: "Ring A" })).toEqual({ dmEquipment: [] });
  });
});

describe("heldStashId (a give's or a theft's entry, before the locks)", () => {
  const data = {
    questItems: [{ name: "Key" }],
    questItemsArchived: [{ name: "Map", stashId: 4 }],
    dmEquipment: [{ name: "Sword", stashId: 9 }],
    inventory: [{ name: "Rope", stashId: 5, quantity: 1 }],
  };

  it("takes the stash id the request names", () => {
    expect(heldStashId(data, { kind: "quest", name: "Anything", stashId: 12 })).toBe(12);
  });

  it("finds a quest row by name, the archived list too", () => {
    expect(heldStashId(data, { kind: "quest", name: "Map" })).toBe(4);
  });

  it("with activeOnly (a theft) looks in the active quest list only", () => {
    expect(heldStashId(data, { kind: "quest", name: "Map" }, true)).toBeUndefined();
    expect(heldStashId({ ...data, questItems: [{ name: "Map", stashId: 6 }] }, { kind: "quest", name: "Map" }, true)).toBe(6);
  });

  it("finds an equipment row by name in dmEquipment", () => {
    expect(heldStashId(data, { kind: "equipment", name: "Sword" })).toBe(9);
    // Equipment is never looked for among the quest items.
    expect(heldStashId(data, { kind: "equipment", name: "Map" })).toBeUndefined();
  });

  it("has none for a pack item, a row without a stash id, or a name not held", () => {
    expect(heldStashId(data, { kind: "inventory" })).toBeUndefined();
    expect(heldStashId(data, { kind: "quest", name: "Key" })).toBeUndefined();
    expect(heldStashId(data, { kind: "quest", name: "Compass" })).toBeUndefined();
    expect(heldStashId({}, { kind: "equipment", name: "Sword" })).toBeUndefined();
  });
});

// Taking a stash entry back (or a give of one) never rewrites
// the pack, so a pack row's id is never at stake there.
describe("takeBackPatch leaves the pack alone", () => {
  it("has no inventory in its patch", () => {
    const data = {
      inventory: [{ name: "Ring", description: "", quantity: 1, id: "aaaaaaaaaaaa" }],
      dmEquipment: [{ name: "Ring", type: "misc", stashId: 3 }],
      questItems: [{ name: "Ring", description: "", stashId: 4 }],
    };
    const equipment = takeBackPatch(data, "equipment", { stashId: 3, name: "Ring" });
    const quest = takeBackPatch(data, "quest", { stashId: 4, name: "Ring" });
    expect(equipment).toEqual({ dmEquipment: [] });
    expect(quest).toEqual({ questItems: [] });
  });
});
