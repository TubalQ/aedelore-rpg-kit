import { describe, it, expect } from "vitest";
import { CharacterDataSchema, InventoryItemSchema, PlayerGiveItemSchema, StealItemSchema } from "./character";
import { ShopActionSchema } from "./shop";

// Guards against "one broken field blanks the WHOLE sheet".
// The requirement: CharacterDataSchema must NEVER fail hard on a single unexpected
// field, since the character sheet would then fall back to empty defaults and
// everything would "disappear" in the UI.
describe("CharacterDataSchema: robust against broken or migrated data", () => {
  it("always parses to a usable object, even with poisoned fields", () => {
    const poisoned = {
      race: "NotARealRace",        // config-driven: race = z.string(), an unknown or editor-added race is KEPT
      class: "Mage",               // valid: kept
      religion: null,
      hp: null,                    // null where a number is expected
      maxHp: "24",                 // numeric string: coerced
      worthiness: "bad",           // not a number
      avatarImage: null,           // null where a string is expected (.default does not catch null)
      attributes: { Strength: 3, Intelligence: 2 },
      skills: { Insight: 3 },
      spells: [{ name: "Fireball", selected: null }], // broken element field
      equippedWeapons: [
        { name: "Staff", damage: "1d6", bonus: "+2", range: "3", break: null }, // break: null, the case this test guards
      ],
      relationships: "notanarray", // not an array
      dmEquipment: [{ name: "Ring", type: "misc", bonuses: [{ stat: "Luck", value: "1" }] }],
    };

    const res = CharacterDataSchema.safeParse(poisoned);
    expect(res.success).toBe(true);
    const d = res.data!;

    // Valid fields are kept
    expect(d.class).toBe("Mage");
    expect(d.attributes.Strength).toBe(3);
    expect(d.attributes.Intelligence).toBe(2);
    expect(d.skills.Insight).toBe(3);

    // Broken fields heal to their default or are coerced instead of failing the parse
    expect(d.race).toBe("NotARealRace");       // race = z.string(): an unknown or editor-added race is kept (never blanks the sheet)
    expect(d.hp).toBe(0);                       // null → 0
    expect(d.maxHp).toBe(24);                   // "24" → 24
    expect(d.worthiness).toBe(0);               // not a number → 0
    expect(d.avatarImage).toBe("");             // null → ""
    expect(d.spells[0].selected).toBe(false);   // null → false, the element survives
    expect(d.equippedWeapons[0].break).toBe(0); // null → 0
    expect(d.relationships).toEqual([]);        // not an array → []
    expect(d.dmEquipment[0].bonuses?.[0].value).toBe(1); // "1" → 1
  });

  it("leaves the values of a fully valid character unchanged", () => {
    const valid = {
      race: null,
      class: "Mage",
      hp: 24,
      maxHp: 30,
      attributes: { Strength: 3 },
      equippedWeapons: [{ name: "Staff", damage: "1d6", bonus: "+2", range: "3", break: 2 }],
    };
    const res = CharacterDataSchema.safeParse(valid);
    expect(res.success).toBe(true);
    expect(res.data!.hp).toBe(24);
    expect(res.data!.maxHp).toBe(30);
    expect(res.data!.equippedWeapons[0].break).toBe(2);
  });

  it("an empty object gives full defaults (never undefined fields)", () => {
    const res = CharacterDataSchema.safeParse({});
    expect(res.success).toBe(true);
    expect(res.data!.hp).toBe(0);
    expect(res.data!.spells).toEqual([]);
    expect(res.data!.equippedWeapons).toEqual([]);
    expect(res.data!.race).toBe(null);
  });

  it("reads void corruption tolerantly: missing, broken or negative is 0, a numeric string is the number", () => {
    expect(CharacterDataSchema.parse({}).voidCorruption).toBe(0);
    expect(CharacterDataSchema.parse({ voidCorruption: 3 }).voidCorruption).toBe(3);
    expect(CharacterDataSchema.parse({ voidCorruption: "2" }).voidCorruption).toBe(2);
    for (const bad of [null, "mycket", -1, 1.5, { step: 2 }]) {
      const res = CharacterDataSchema.safeParse({ voidCorruption: bad, hp: 5 });
      expect(res.success).toBe(true);
      expect(res.data!.voidCorruption).toBe(0);
      expect(res.data!.hp).toBe(5);
    }
  });
});

describe("pack rows read as loose objects with an optional id", () => {
  it("keeps the row's id and a key this code does not know", () => {
    const row = { name: "Rope", description: "", quantity: 1, id: "0123456789ab", note: { x: 1 } };
    expect(InventoryItemSchema.parse(row)).toEqual(row);
    expect(CharacterDataSchema.parse({ inventory: [row] }).inventory).toEqual([row]);
  });

  it("reads a malformed id as none and keeps the row", () => {
    for (const id of ["XYZ", 5, "0123456789AB", "0123456789a"]) {
      const read = CharacterDataSchema.parse({ inventory: [{ name: "Rope", id }] }).inventory;
      expect(read).toHaveLength(1);
      expect(read[0].name).toBe("Rope");
      expect(read[0].id).toBeUndefined();
    }
  });

  it("keeps an unknown key on a pack row at runtime", () => {
    const read = CharacterDataSchema.parse({ inventory: [{ name: "a", description: "", quantity: 1, descripton: "x" }] }).inventory;
    expect(read[0]).toMatchObject({ descripton: "x" });
  });

  it("reads a row without an id as before: no id is made up", () => {
    expect(CharacterDataSchema.parse({ inventory: [{ name: " Rope ", quantity: "2" }] }).inventory).toEqual([
      { name: "Rope", description: "", quantity: 2 },
    ]);
  });
});

describe("give, steal and sell name a pack row by its rowId alone", () => {
  const row = { kind: "inventory", rowId: "0123456789ab" } as const;

  it("accepts a well-formed rowId, with a count for a give", () => {
    expect(PlayerGiveItemSchema.parse(row)).toEqual(row);
    expect(PlayerGiveItemSchema.parse({ ...row, count: 2 })).toEqual({ ...row, count: 2 });
    expect(StealItemSchema.parse(row)).toEqual(row);
    expect(ShopActionSchema.parse({ action: "sell", rowId: row.rowId, quantity: 1, expected: 5 })).toEqual({ action: "sell", rowId: row.rowId, quantity: 1, expected: 5 });
  });

  it("requires the rowId and refuses a malformed one", () => {
    expect(PlayerGiveItemSchema.safeParse({ kind: "inventory", index: 0, name: "Torch" }).success).toBe(false);
    expect(StealItemSchema.safeParse({ kind: "inventory", index: 0, name: "Torch" }).success).toBe(false);
    expect(ShopActionSchema.safeParse({ action: "sell", index: 0, name: "Club", quantity: 1, expected: 5 }).success).toBe(false);
    expect(PlayerGiveItemSchema.safeParse({ ...row, rowId: "nope" }).success).toBe(false);
    expect(StealItemSchema.safeParse({ ...row, rowId: "0123456789AB" }).success).toBe(false);
  });

  it("the strict steal and sale refuse the old index and name next to the rowId; the give drops them", () => {
    expect(StealItemSchema.safeParse({ ...row, index: 0, name: "Torch" }).success).toBe(false);
    expect(ShopActionSchema.safeParse({ action: "sell", rowId: row.rowId, index: 0, name: "Club", quantity: 1, expected: 5 }).success).toBe(false);
    expect(PlayerGiveItemSchema.parse({ ...row, index: 0, name: "Torch", description: "" })).toEqual(row);
  });
});

describe("a theft may name a quest item", () => {
  it("accepts a quest item by name and stash id, strictly", () => {
    expect(StealItemSchema.parse({ kind: "quest", name: "Map", stashId: 4 })).toEqual({ kind: "quest", name: "Map", stashId: 4 });
    expect(StealItemSchema.parse({ kind: "quest", name: "Map" })).toEqual({ kind: "quest", name: "Map" });
    expect(StealItemSchema.safeParse({ kind: "quest", name: "Map", archived: true }).success).toBe(false);
    expect(StealItemSchema.safeParse({ kind: "quest", name: "" }).success).toBe(false);
  });
});
