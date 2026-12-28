import { describe, expect, it } from "vitest";
import { CharacterDataSchema } from "@/lib/schemas/character";
import { stealableItems } from "./steal-items";

// The thief reads names only: active quest items, DM equipment and
// pack rows, never an archived quest item, a description or a count.

describe("what a thief sees in a bag", () => {
  it("lists the active quest items, the DM equipment and the pack by name, with the reference to take each", () => {
    const raw = {
      dmEquipment: [{ name: "Frost Blade", type: "weapon", stashId: 7 }, { name: "Cloak", type: "misc" }],
      inventory: [{ name: "Rope", description: "Fifty feet", quantity: 3, id: "aaaaaaaaaaa1" }, { bad: true }, { name: "Torch", quantity: 1, id: "aaaaaaaaaaa2" }],
      questItems: [{ name: "Map", description: "Secret", sessionName: "Night one", stashId: 4 }, { name: "Ring", description: "Engraved" }],
      questItemsArchived: [{ name: "Letter", description: "Sealed", stashId: 5 }],
    };
    const items = stealableItems(CharacterDataSchema.parse(raw), raw.inventory);
    expect(items).toEqual([
      { key: "q4", kind: "quest", name: "Map", take: { kind: "quest", name: "Map", stashId: 4 } },
      { key: "q-1-Ring", kind: "quest", name: "Ring", take: { kind: "quest", name: "Ring" } },
      { key: "e7", kind: "equipment", name: "Frost Blade", take: { kind: "equipment", name: "Frost Blade", stashId: 7 } },
      { key: "e-1-Cloak", kind: "equipment", name: "Cloak", take: { kind: "equipment", name: "Cloak" } },
      // A pack row is taken by its id alone.
      { key: "i:aaaaaaaaaaa1", kind: "inventory", name: "Rope", take: { kind: "inventory", rowId: "aaaaaaaaaaa1" } },
      { key: "i:aaaaaaaaaaa2", kind: "inventory", name: "Torch", take: { kind: "inventory", rowId: "aaaaaaaaaaa2" } },
    ]);
    // The name only: no description, session or count, and no archived quest item.
    expect(JSON.stringify(items)).not.toMatch(/Secret|Engraved|Night|Letter|Sealed|Fifty|quantity/);
  });

  it("leaves a pack row without a well-formed id out: it cannot be named", () => {
    const raw = {
      inventory: [{ name: "Rope", description: "", quantity: 1, id: "aaaaaaaaaaaa" }, 5, { name: "Torch", quantity: 1 }, { name: "Chalk", id: "XYZ" }],
    };
    expect(stealableItems(CharacterDataSchema.parse(raw), raw.inventory)).toEqual([
      { key: "i:aaaaaaaaaaaa", kind: "inventory", name: "Rope", take: { kind: "inventory", rowId: "aaaaaaaaaaaa" } },
    ]);
  });

  it("leaves the target's starting gear out while its race and class step is open", () => {
    const raw = {
      inventory: [
        { name: "Longsword", description: "", quantity: 1, ref: { kind: "weapon", name: "Longsword" }, starting: true, id: "aaaaaaaaaaaa" },
        { name: "Club", description: "", quantity: 1, ref: { kind: "weapon", name: "Club" }, id: "bbbbbbbbbbbb" },
      ],
    };
    const data = CharacterDataSchema.parse(raw);
    expect(stealableItems(data, raw.inventory, true).map((i) => i.name)).toEqual(["Club"]);
    expect(stealableItems(data, raw.inventory, false).map((i) => i.name)).toEqual(["Longsword", "Club"]);
  });

  it("keeps a row marked as starting gear without a reference in the bag: the server marks only gear", () => {
    const raw = { inventory: [{ name: "Ruby", description: "", quantity: 5, starting: true, id: "cccccccccccc" }] };
    const data = CharacterDataSchema.parse(raw);
    expect(stealableItems(data, raw.inventory, true).map((i) => i.name)).toEqual(["Ruby"]);
  });

  it("never puts a free pick in the bag, whatever the target's step; a free marker on a row without a ref changes nothing", () => {
    const raw = {
      inventory: [
        { name: "Longsword", description: "", quantity: 1, ref: { kind: "weapon", name: "Longsword" }, free: true, id: "aaaaaaaaaaaa" },
        { name: "Club", description: "", quantity: 1, ref: { kind: "weapon", name: "Club" }, id: "bbbbbbbbbbbb" },
        { name: "Note", description: "", quantity: 1, free: true, id: "cccccccccccc" },
      ],
    };
    const data = CharacterDataSchema.parse(raw);
    expect(stealableItems(data, raw.inventory, false).map((i) => i.name)).toEqual(["Club", "Note"]);
    expect(stealableItems(data, raw.inventory, true).map((i) => i.name)).toEqual(["Club", "Note"]);
  });

  it("is empty for an empty bag", () => {
    expect(stealableItems(CharacterDataSchema.parse({}), undefined)).toEqual([]);
  });
});
