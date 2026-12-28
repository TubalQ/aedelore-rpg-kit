import { describe, expect, it } from "vitest";
import { CharacterDataSchema, POTION_COUNT_MAX } from "@/lib/schemas/character";
import {
  applyCharacterPatch,
  baseAfterSave,
  baseFor,
  mergeAgainstBase,
  mergeCharacterPatch,
  triedAfterFailure,
  triedAfterSave,
  triedFor,
  withBase,
  withoutCharacterKey,
} from "./character-patch";

describe("character patches with one stat at a time", () => {
  it("two quick edits to different stats both reach the save", () => {
    expect(mergeCharacterPatch({ attributes: { Strength: 4 } }, { attributes: { Agility: 2 }, hp: 3 })).toEqual({
      attributes: { Strength: 4, Agility: 2 },
      hp: 3,
    });
  });

  it("the sheet keeps the other stats when one changes", () => {
    const data = CharacterDataSchema.parse({ attributes: { Strength: 5, Agility: 2 }, skills: { Athletics: 4 } });
    const next = applyCharacterPatch(data, { attributes: { Strength: 4 } });
    expect(next.attributes).toEqual({ Strength: 4, Agility: 2 });
    expect(next.skills).toEqual({ Athletics: 4 });
  });

  it("other keys are replaced as before", () => {
    const data = CharacterDataSchema.parse({ background: "old" });
    expect(applyCharacterPatch(data, { background: "new" }).background).toBe("new");
  });
});

describe("mergeAgainstBase", () => {
  it("writes a value the store has not changed since the sheet's base", () => {
    expect(mergeAgainstBase({ hp: 10, gold: 3 }, { hp: 11 }, { hp: 10 })).toEqual({ patch: { hp: 11 }, conflicts: [] });
  });

  it("applies a number as a change on top of what is stored now: DM damage is kept", () => {
    // Sheet saw 10 and healed to 11; the DM had dealt 5 meanwhile (stored 5).
    expect(mergeAgainstBase({ hp: 5 }, { hp: 11 }, { hp: 10 })).toEqual({ patch: { hp: 6 }, conflicts: [] });
    expect(mergeAgainstBase({ gold: 1 }, { gold: 0 }, { gold: 4 })).toEqual({ patch: { gold: 0 }, conflicts: [] });
  });

  it("does not write a list changed meanwhile, and reports it", () => {
    // The player archived Map from a sheet that had not seen the DM hand out Key.
    const stored = { questItems: [{ name: "Map", stashId: 1 }, { name: "Key", stashId: 2 }], questItemsArchived: [] };
    const base = { questItems: [{ name: "Map", stashId: 1 }], questItemsArchived: [] };
    const patch = { questItems: [], questItemsArchived: [{ name: "Map", stashId: 1 }] };
    // Neither list is written: Key is kept, and Map is not left in both lists.
    expect(mergeAgainstBase(stored, patch, base)).toEqual({ patch: {}, conflicts: ["questItems", "questItemsArchived"] });
  });

  it("writes a list whose stored value is still the base, whatever the key order", () => {
    const stored = { relationships: [{ name: "Bo", relation: "friend" }] };
    const base = { relationships: [{ relation: "friend", name: "Bo" }] };
    expect(mergeAgainstBase(stored, { relationships: [] }, base)).toEqual({ patch: { relationships: [] }, conflicts: [] });
  });

  it("merges attributes and skills stat by stat", () => {
    // Strength: sheet 5 -> 4, an XP purchase made it 6 meanwhile -> 5. Agility unchanged -> written.
    expect(
      mergeAgainstBase({ attributes: { Strength: 6, Agility: 2 } }, { attributes: { Strength: 4, Agility: 3 } }, { attributes: { Strength: 5, Agility: 2 } }),
    ).toEqual({ patch: { attributes: { Strength: 5, Agility: 3 } }, conflicts: [] });
  });

  it("writes keys without a base as before", () => {
    expect(mergeAgainstBase({ hp: 5 }, { hp: 11, notes: "x" }, {})).toEqual({ patch: { hp: 11, notes: "x" }, conflicts: [] });
  });

  // A retry of a save that landed with its answer lost.
  it("takes a stored value equal to what a failed save tried as the sheet's own", () => {
    const tried = { hp: 11, attributes: { Strength: 6 }, relationships: [] };
    const stored = { hp: 11, attributes: { Strength: 6 }, relationships: [] };
    const base = { hp: 10, attributes: { Strength: 5 }, relationships: [{ name: "Bo" }] };
    expect(mergeAgainstBase(stored, { hp: 12, attributes: { Strength: 7 }, relationships: [] }, base, tried)).toEqual({
      patch: { hp: 12, attributes: { Strength: 7 }, relationships: [] },
      conflicts: [],
    });
  });

  it("still merges against the base when the failed save did not land", () => {
    expect(mergeAgainstBase({ hp: 5 }, { hp: 11 }, { hp: 10 }, { hp: 11 })).toEqual({ patch: { hp: 6 }, conflicts: [] });
  });
});

describe("what failed saves tried", () => {
  it("is kept per stat after a failure, sent for the keys of the next save, and dropped once it lands", () => {
    let tried = triedAfterFailure({}, { hp: 11, attributes: { Strength: 6 } });
    tried = triedAfterFailure(tried, { attributes: { Agility: 3 } });
    expect(tried).toEqual({ hp: 11, attributes: { Strength: 6, Agility: 3 } });
    expect(triedFor(tried, { hp: 12, gold: 1 })).toEqual({ hp: 11 });
    expect(triedAfterSave(tried, { hp: 12 })).toEqual({ attributes: { Strength: 6, Agility: 3 } });
  });
});

describe("the sheet's bases", () => {
  it("records the value before the first change of a key, and of each stat", () => {
    const before = { hp: 10, attributes: { Strength: 5, Agility: 2 } };
    let base = withBase({}, before, { hp: 11 });
    base = withBase(base, { ...before, hp: 11 }, { hp: 12, attributes: { Strength: 4 } });
    expect(base).toEqual({ hp: 10, attributes: { Strength: 5 } });
    expect(baseFor(base, { hp: 12, attributes: { Strength: 4 } })).toEqual({ hp: 10, attributes: { Strength: 5 } });
    expect(baseFor(base, { gold: 1 })).toEqual({});
  });

  it("after a save: dropped when not changed again; a number changed again is based on the value sent", () => {
    const base = { hp: 10, gold: 3 };
    // The server merged hp (stored 5, +1 -> 6): the sheet's next change builds on the 11 it sent.
    const after = baseAfterSave(base, { hp: 11, gold: 4 }, { hp: 6, gold: 4 }, new Set(["hp"]), []);
    expect(after).toEqual({ hp: 11 });
    const stats = baseAfterSave({ attributes: { Strength: 5 } }, { attributes: { Strength: 6 } }, { attributes: { Strength: 9 } }, new Set(["attributes"]), []);
    expect(stats).toEqual({ attributes: { Strength: 6 } });
  });

  it("after a save: a list changed again is based on the server's form of it", () => {
    const after = baseAfterSave({ relationships: [] }, { relationships: [{ name: "Bo" }] }, { relationships: [{ name: "Bo", note: "" }] }, new Set(["relationships"]), []);
    expect(after).toEqual({ relationships: [{ name: "Bo", note: "" }] });
  });

  it("a stale sheet's '+' presses during a merged save stay changes on top of the stored value", () => {
    // Stored 16/16 (another tab), the sheet still shows 10. "+" sends 11 on
    // base 10; "+" twice more while it saves makes the sheet 13.
    const stored: Record<string, unknown> = { hp: 16, maxHp: 16 };
    let base = withBase({}, { hp: 10 }, { hp: 11 });
    const first = mergeAgainstBase(stored, { hp: 11 }, baseFor(base, { hp: 11 }));
    Object.assign(stored, first.patch);
    expect(stored.hp).toBe(16);
    base = baseAfterSave(base, { hp: 11 }, stored, new Set(["hp"]), first.conflicts);
    const second = mergeAgainstBase(stored, { hp: 13 }, baseFor(base, { hp: 13 }));
    Object.assign(stored, second.patch);
    // Two more "+" on a full 16/16: still 16, never lowered to the sheet's 13.
    expect(stored.hp).toBe(16);

    // And a "-1" that lands as 15 while "-1, -1" more are made: 13 in the end.
    const lowered: Record<string, unknown> = { hp: 16, maxHp: 16 };
    let b = withBase({}, { hp: 10 }, { hp: 9 });
    const one = mergeAgainstBase(lowered, { hp: 9 }, baseFor(b, { hp: 9 }));
    Object.assign(lowered, one.patch);
    b = baseAfterSave(b, { hp: 9 }, lowered, new Set(["hp"]), one.conflicts);
    Object.assign(lowered, mergeAgainstBase(lowered, { hp: 7 }, baseFor(b, { hp: 7 })).patch);
    expect(lowered.hp).toBe(13);
  });

  it("after a conflict: a key changed again keeps the old base, so that change is rejected too", () => {
    const base = { relationships: [{ name: "Bo" }] };
    expect(baseAfterSave(base, { relationships: [] }, { relationships: [{ name: "Bo" }, { name: "Ida" }] }, new Set(["relationships"]), ["relationships"])).toEqual(base);
    expect(baseAfterSave(base, { relationships: [] }, {}, new Set(), ["relationships"])).toEqual({});
  });
});

describe("withoutCharacterKey", () => {
  it("takes one key out, and is null when nothing else is left", () => {
    expect(withoutCharacterKey({ gold: 2, background: "x" }, "gold")).toEqual({ background: "x" });
    expect(withoutCharacterKey({ gold: 2 }, "gold")).toBeNull();
    expect(withoutCharacterKey({ background: "x" }, "gold")).toEqual({ background: "x" });
  });
});

describe("a transform's keys are kept together", () => {
  it("drops the form's HP, max HP and weapons when its transform state conflicts", () => {
    const stored = { transformState: { active: null, charges: 2, maxCharges: 2 }, hp: 14, maxHp: 14, equippedWeapons: [] };
    const base = { transformState: { active: null, charges: 1, maxCharges: 2 }, hp: 7, maxHp: 14, equippedWeapons: [] };
    const patch = { transformState: { active: "bear", charges: 0, maxCharges: 2 }, hp: 20, maxHp: 20, equippedWeapons: [{ name: "Claw" }] };
    const out = mergeAgainstBase(stored, patch, base);
    expect(out.patch).toEqual({});
    expect(out.conflicts.sort()).toEqual(["equippedWeapons", "hp", "maxHp", "transformState"]);
  });

  it("still merges a plain HP edit as a number", () => {
    expect(mergeAgainstBase({ hp: 10 }, { hp: 6 }, { hp: 8 }).patch).toEqual({ hp: 8 });
  });
});

describe("a number merged with a change made meanwhile keeps the rules", () => {
  const bounds = {
    ranges: { worthiness: { min: -10, max: 10 }, willpower: { min: 0, max: 3 }, gold: { min: 0, max: 9999 } },
    allowed: { food: [0, 6, 10] },
  };

  it("lets Worthiness stay negative, down to the rules' min", () => {
    expect(mergeAgainstBase({ worthiness: -4 }, { worthiness: -3 }, { worthiness: -2 }, {}, bounds).patch).toEqual({ worthiness: -5 });
    expect(mergeAgainstBase({ worthiness: -9 }, { worthiness: -5 }, { worthiness: -2 }, {}, bounds).patch).toEqual({ worthiness: -10 });
  });

  it("stops at the rules' max: two +1 at once leave willpower at its max", () => {
    expect(mergeAgainstBase({ willpower: 3 }, { willpower: 3 }, { willpower: 2 }, {}, bounds).patch).toEqual({ willpower: 3 });
  });

  it("reports food that would land on a value the rules do not allow as a conflict", () => {
    expect(mergeAgainstBase({ food: 6 }, { food: 6 }, { food: 10 }, {}, bounds)).toEqual({ patch: {}, conflicts: ["food"] });
    expect(mergeAgainstBase({ food: 10 }, { food: 0 }, { food: 6 }, {}, bounds).conflicts).toEqual(["food"]);
    // A change that lands on an allowed value is merged.
    expect(mergeAgainstBase({ food: 10 }, { food: 0 }, { food: 6 }, {}, { ...bounds, allowed: { food: [0, 4, 6, 10] } }).patch).toEqual({ food: 4 });
  });

  it("holds HP and arcana at their max, the save's max before the stored one", () => {
    expect(mergeAgainstBase({ hp: 20, maxHp: 20 }, { hp: 12 }, { hp: 10 }).patch).toEqual({ hp: 20 });
    expect(mergeAgainstBase({ hp: 18, maxHp: 20 }, { hp: 12, maxHp: 25 }, { hp: 10, maxHp: 20 }).patch).toEqual({ hp: 20, maxHp: 25 });
    expect(mergeAgainstBase({ arcana: 16, maxArcana: 16 }, { arcana: 5 }, { arcana: 3 }).patch).toEqual({ arcana: 16 });
    // The max merged too: read as it will be written, not as the save sent it.
    expect(mergeAgainstBase({ hp: 30, maxHp: 30 }, { hp: 25, maxHp: 25 }, { hp: 20, maxHp: 20 }).patch).toEqual({ hp: 35, maxHp: 35 });
    expect(mergeAgainstBase({ hp: 18, maxHp: 15 }, { hp: 30, maxHp: 30 }, { hp: 20, maxHp: 20 }).patch).toEqual({ hp: 25, maxHp: 25 });
    // No max yet (0): no cap.
    expect(mergeAgainstBase({ hp: 5, maxHp: 0 }, { hp: 9 }, { hp: 4 }).patch).toEqual({ hp: 10 });
  });

  it("writes a value as saved when nothing changed meanwhile (the route checked it already)", () => {
    expect(mergeAgainstBase({ worthiness: -2 }, { worthiness: -3 }, { worthiness: -2 }, {}, bounds).patch).toEqual({ worthiness: -3 });
  });
});

describe("potions merge per potion", () => {
  const capped = { ranges: {}, allowed: {}, entries: { potions: { heal: 3, mana: 5 } } };

  it("keeps a potion changed meanwhile and writes the one the save changed, with no conflict", () => {
    // A purchase raised mana from 0 to 2 while the sheet drank a heal.
    const merged = mergeAgainstBase({ potions: { heal: 3, mana: 2 } }, { potions: { heal: 2, mana: 0 } }, { potions: { heal: 3, mana: 0 } });
    expect(merged).toEqual({ patch: { potions: { heal: 2, mana: 2 } }, conflicts: [] });
  });

  it("combines two quick potion edits before saving", () => {
    expect(mergeCharacterPatch({ potions: { heal: 1 } }, { potions: { mana: 2 } })).toEqual({ potions: { heal: 1, mana: 2 } });
  });

  it("stops a merged count at its potion's cap, as HP stops at max HP", () => {
    expect(mergeAgainstBase({ potions: { heal: 3 } }, { potions: { heal: 3 } }, { potions: { heal: 2 } }, {}, capped).patch).toEqual({ potions: { heal: 3 } });
  });

  it("lets a count above a lowered cap stay or fall, never rise", () => {
    // Stored 5 above the cap of 3: a step down from a stale 6 lands on 4.
    expect(mergeAgainstBase({ potions: { heal: 5 } }, { potions: { heal: 5 } }, { potions: { heal: 6 } }, {}, capped).patch).toEqual({ potions: { heal: 4 } });
    expect(mergeAgainstBase({ potions: { heal: 5 } }, { potions: { heal: 7 } }, { potions: { heal: 6 } }, {}, capped).patch).toEqual({ potions: { heal: 5 } });
  });

  it("never merges a count above what a count holds, without bounds", () => {
    expect(mergeAgainstBase({ potions: { heal: POTION_COUNT_MAX } }, { potions: { heal: 5 } }, { potions: { heal: 4 } }).patch).toEqual({ potions: { heal: POTION_COUNT_MAX } });
  });

  it("records and sends the base per potion", () => {
    const base = withBase({}, { potions: { heal: 3, mana: 1 } }, { potions: { heal: 2 } });
    expect(base).toEqual({ potions: { heal: 3 } });
    const next = withBase(base, { potions: { heal: 2, mana: 1 } }, { potions: { heal: 2, mana: 0 } });
    expect(next).toEqual({ potions: { heal: 3, mana: 1 } });
    expect(baseFor(next, { potions: { mana: 0 } })).toEqual({ potions: { mana: 1 } });
  });
});
