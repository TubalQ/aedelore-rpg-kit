import { describe, expect, it } from "vitest";
import { CharacterDataSchema, PACK_ROW_ID_PATTERN, type CharacterData } from "@/lib/schemas/character";
import { ownedGearGrowth, ownedGearOf } from "./owned-gear";
import { addPackItemPatch, packDraftOf, packItemFromDraft, packQuantityPatch, removePackItemPatch, replacePackItemPatch } from "./inventory";

// The sheet's pack writers keep a row's id, its gear reference
// and any key a newer release wrote (release A), and a row the sheet adds
// gets a fresh id (release B).

const ROW_ID = "0123456789ab";
const char = (inventory: unknown[]): CharacterData => CharacterDataSchema.parse({ inventory });

const sword = { name: "Club", description: "Old", quantity: 2, id: ROW_ID, ref: { kind: "weapon", name: "Club" }, future: { x: 1 } };

describe("the sheet's pack writers keep a row's id", () => {
  it("an edit takes only name, description and quantity from the form, and keeps id, ref and unknown keys", () => {
    const data = char([sword, { name: "Rope", description: "", quantity: 1, id: "bbbbbbbbbbbb", future: 1 }]);
    // What the edit form submits: its own three fields, read with the pack's schema.
    const edit = packItemFromDraft({ ...packDraftOf(data.inventory[0]), name: "Big club" })!;
    expect(replacePackItemPatch(data, 0, edit).inventory).toEqual([{ ...sword, name: "Big club" }, data.inventory[1]]);
    const rope = packItemFromDraft({ ...packDraftOf(data.inventory[1]), quantity: 3 })!;
    expect(replacePackItemPatch(data, 1, rope).inventory[1]).toEqual({ ...data.inventory[1], quantity: 3 });
  });

  it("a gear row keeps the quantity it has now, not the stale one the form captured, so the save is no owned gear made", () => {
    const opened = char([sword]);
    const draft = packDraftOf(opened.inventory[0]);
    // A give or a theft took one while the form was open.
    const now = char([{ ...sword, quantity: 1 }]);
    const edit = packItemFromDraft({ ...draft, description: "Notched" })!;
    const next = replacePackItemPatch(now, 0, edit).inventory;
    expect(next).toEqual([{ ...sword, quantity: 1, description: "Notched" }]);
    expect(ownedGearGrowth(ownedGearOf(now), ownedGearOf({ ...now, inventory: next }))).toBeNull();
  });

  it("an edit form never carries the row's id or ref, so the form cannot write them", () => {
    expect(packDraftOf(char([sword]).inventory[0])).toEqual({ name: "Club", description: "Old", quantity: 2 });
  });

  it("a quantity change keeps the id and every other key", () => {
    expect(packQuantityPatch(char([sword]), 0, 5)?.inventory).toEqual([{ ...sword, quantity: 5 }]);
  });

  it("removing a row and adding one leave the other rows' ids alone", () => {
    const data = char([sword, { name: "Rope", description: "", quantity: 1, id: "bbbbbbbbbbbb" }]);
    expect(removePackItemPatch(data, 1).inventory).toEqual([sword]);
    const added = addPackItemPatch(data, packItemFromDraft({ name: "Torch", description: "", quantity: 1 })!).inventory;
    expect(added.slice(0, 2)).toEqual(data.inventory);
    expect(added[2]).toEqual({ name: "Torch", description: "", quantity: 1, id: expect.stringMatching(PACK_ROW_ID_PATTERN) });
    expect([ROW_ID, "bbbbbbbbbbbb"]).not.toContain(added[2].id);
  });

  it("an added row gets an id, also in a pack without any", () => {
    const first = addPackItemPatch(char([]), packItemFromDraft({ name: "Torch", description: "", quantity: 2 })!).inventory;
    expect(first).toEqual([{ name: "Torch", description: "", quantity: 2, id: expect.stringMatching(PACK_ROW_ID_PATTERN) }]);
    const second = addPackItemPatch(char(first), packItemFromDraft({ name: "Torch", description: "", quantity: 2 })!).inventory;
    // A second add is its own row, not a stack, with its own id.
    expect(second).toHaveLength(2);
    expect(second[1].id).toMatch(PACK_ROW_ID_PATTERN);
    expect(second[1].id).not.toBe(first[0].id);
  });

  it("rows without ids behave as before", () => {
    const data = char([{ name: "Rope", description: "", quantity: 1 }, { name: "Club", description: "", quantity: 1, ref: { kind: "weapon", name: "Club" } }]);
    expect(replacePackItemPatch(data, 0, { name: "Rope", description: "Long", quantity: 2 }).inventory[0]).toEqual({ name: "Rope", description: "Long", quantity: 2 });
    // The gear reference stays through an edit (before this, the component added it back).
    expect(replacePackItemPatch(data, 1, { name: "My club", description: "", quantity: 1 }).inventory[1]).toEqual({
      name: "My club",
      description: "",
      quantity: 1,
      ref: { kind: "weapon", name: "Club" },
    });
    expect(packQuantityPatch(data, 0, 1)).toBeNull();
    expect(packQuantityPatch(data, 0, 0)).toBeNull();
    expect(packQuantityPatch(data, 0, 4)?.inventory[0]).toEqual({ name: "Rope", description: "", quantity: 4 });
  });
});
