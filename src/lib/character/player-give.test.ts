import { describe, expect, it } from "vitest";
import { planPlayerGive } from "./player-give";
import { INVENTORY_LIMITS, PACK_ROW_ID_PATTERN } from "@/lib/schemas/character";

/** A row the recipient gets as a new row: with a fresh row id. */
const fresh = <T extends object>(row: T) => ({ ...row, id: expect.stringMatching(PACK_ROW_ID_PATTERN) });

describe("planPlayerGive: quest items", () => {
  const giver = {
    questItems: [{ name: "Map", description: "Old map", stashId: 1 }, { name: "Key", description: "", stashId: 2 }],
    questItemsArchived: [{ name: "Letter", description: "Sealed", stashId: 3 }],
  };

  it("moves an active quest item into the recipient's active list", () => {
    expect(planPlayerGive(giver, { questItems: [{ name: "Coin", description: "" }] }, { kind: "quest", name: "Map", stashId: 1 })).toEqual({
      from: { questItems: [{ name: "Key", description: "", stashId: 2 }] },
      to: { questItems: [{ name: "Coin", description: "" }, { name: "Map", description: "Old map", stashId: 1 }] },
      stashId: 1,
    });
  });

  it("an archived quest item lands in the recipient's active list", () => {
    expect(planPlayerGive(giver, {}, { kind: "quest", name: "Letter", stashId: 3 })).toEqual({
      from: { questItemsArchived: [] },
      to: { questItems: [{ name: "Letter", description: "Sealed", stashId: 3 }] },
      stashId: 3,
    });
  });

  it("follows the stash id after the entry was renamed in the stash", () => {
    expect(planPlayerGive(giver, {}, { kind: "quest", name: "Treasure map", stashId: 1 })?.to).toEqual({
      questItems: [{ name: "Map", description: "Old map", stashId: 1 }],
    });
  });

  it("matches a row from before stash ids on its name", () => {
    const legacy = { questItems: [{ name: "Ring", description: "" }] };
    expect(planPlayerGive(legacy, {}, { kind: "quest", name: "Ring" })).toEqual({
      from: { questItems: [] },
      to: { questItems: [{ name: "Ring", description: "" }] },
      stashId: undefined,
    });
  });

  it("by name alone moves only the first row, not another entry with the same name", () => {
    const two = { questItems: [{ name: "Ring", stashId: 5 }, { name: "Ring", stashId: 6 }] };
    expect(planPlayerGive(two, {}, { kind: "quest", name: "Ring" })).toEqual({
      from: { questItems: [{ name: "Ring", stashId: 6 }] },
      to: { questItems: [{ name: "Ring", stashId: 5 }] },
      stashId: 5,
    });
  });

  it("moves only the stash row, and leaves a row from before stash ids with the same name", () => {
    const mixed = { questItems: [{ name: "Letter" }, { name: "Letter", stashId: 7 }] };
    expect(planPlayerGive(mixed, {}, { kind: "quest", name: "Letter", stashId: 7 })).toEqual({
      from: { questItems: [{ name: "Letter" }] },
      to: { questItems: [{ name: "Letter", stashId: 7 }] },
      stashId: 7,
    });
  });

  it("an unrelated row from before stash ids with the same name at the recipient is not the same entry", () => {
    const recipient = { questItems: [{ name: "Map", description: "Another map" }] };
    expect(planPlayerGive(giver, recipient, { kind: "quest", name: "Map", stashId: 1 })?.to).toEqual({
      questItems: [{ name: "Map", description: "Another map" }, { name: "Map", description: "Old map", stashId: 1 }],
    });
  });

  it("a recipient who already holds the entry (shared by the DM) keeps theirs: the giver just loses it", () => {
    const recipient = { questItemsArchived: [{ name: "Map", description: "", stashId: 1 }] };
    expect(planPlayerGive(giver, recipient, { kind: "quest", name: "Map", stashId: 1 })).toEqual({
      from: { questItems: [{ name: "Key", description: "", stashId: 2 }] },
      to: {},
      stashId: 1,
    });
  });

  it("null when the giver does not hold it", () => {
    expect(planPlayerGive(giver, {}, { kind: "quest", name: "Map", stashId: 9 })).toBeNull();
    expect(planPlayerGive(giver, {}, { kind: "quest", name: "Compass" })).toBeNull();
    expect(planPlayerGive({}, {}, { kind: "quest", name: "Map", stashId: 1 })).toBeNull();
  });
});

describe("planPlayerGive: a theft takes only an active quest item", () => {
  const target = {
    questItems: [{ name: "Map", description: "Old map", stashId: 1 }],
    questItemsArchived: [{ name: "Letter", description: "Sealed", stashId: 3 }, { name: "Map", description: "Copy" }],
  };

  it("moves the active row into the thief's active list", () => {
    expect(planPlayerGive(target, { questItemsArchived: [{ name: "Coin", description: "" }] }, { kind: "quest", name: "Map", stashId: 1 }, { activeOnly: true })).toEqual({
      from: { questItems: [] },
      to: { questItems: [{ name: "Map", description: "Old map", stashId: 1 }] },
      stashId: 1,
    });
  });

  it("is null for an archived one, by stash id or by name", () => {
    expect(planPlayerGive(target, {}, { kind: "quest", name: "Letter", stashId: 3 }, { activeOnly: true })).toBeNull();
    expect(planPlayerGive(target, {}, { kind: "quest", name: "Letter" }, { activeOnly: true })).toBeNull();
  });

  it("by name takes the active row, never an archived one with the same name", () => {
    const plan = planPlayerGive({ ...target, questItems: [] }, {}, { kind: "quest", name: "Map" }, { activeOnly: true });
    expect(plan).toBeNull();
    expect(planPlayerGive(target, {}, { kind: "quest", name: "Map" }, { activeOnly: true })?.from).toEqual({ questItems: [] });
  });
});

describe("planPlayerGive: DM equipment", () => {
  const blade = { name: "Frost Blade", type: "weapon", damage: "1d8", hp: 3, maxHp: 10, stashId: 7 };
  const ring = { name: "Gold Ring", type: "misc", wearSlot: "ring", stashId: 8 };

  it("moves the row as the giver had it (its HP included) and empties the slot its (DM) copy was equipped in", () => {
    const giver = {
      dmEquipment: [blade, ring],
      equippedWeapons: [{ name: "Frost Blade (DM)", damage: "1d8", stashId: 7 }, { name: "Dagger" }],
      wornItems: [{ name: "Gold Ring", stashId: 8 }],
    };
    expect(planPlayerGive(giver, { dmEquipment: [] }, { kind: "equipment", name: "Frost Blade", stashId: 7 })).toEqual({
      from: { dmEquipment: [ring], equippedWeapons: [{ name: "Dagger" }] },
      to: { dmEquipment: [blade] },
      stashId: 7,
    });
  });

  it("takes a worn misc piece off at the giver", () => {
    const giver = { dmEquipment: [blade, ring], wornItems: [{ name: "Gold Ring", stashId: 8 }] };
    expect(planPlayerGive(giver, {}, { kind: "equipment", name: "Gold Ring", stashId: 8 })).toEqual({
      from: { dmEquipment: [blade], wornItems: [] },
      to: { dmEquipment: [ring] },
      stashId: 8,
    });
  });

  it("empties the armor and shield slots of a copy without a stash id, by name", () => {
    const plate = { name: "Plate", type: "armor", bodypart: "chest" };
    const giver = {
      dmEquipment: [plate],
      equippedArmor: [{ name: "Plate (DM)", bodypart: "chest" }, { name: "Helm", bodypart: "head" }],
      equippedShield: { name: "Plate (DM)" },
    };
    expect(planPlayerGive(giver, {}, { kind: "equipment", name: "Plate" })).toEqual({
      from: { dmEquipment: [], equippedArmor: [{ name: "Helm", bodypart: "head" }], equippedShield: null },
      to: { dmEquipment: [plate] },
      stashId: undefined,
    });
  });

  it("a recipient who already holds the entry gets no second one", () => {
    expect(planPlayerGive({ dmEquipment: [blade] }, { dmEquipment: [{ ...blade, hp: 10 }] }, { kind: "equipment", name: "Frost Blade", stashId: 7 })).toEqual({
      from: { dmEquipment: [] },
      to: {},
      stashId: 7,
    });
  });

  it("keeps a row from before stash ids with the same name, and its worn reference", () => {
    const legacy = { name: "Gold Ring", type: "misc", wearSlot: "ring" };
    const giver = { dmEquipment: [legacy, ring], wornItems: [{ name: "Gold Ring" }, { name: "Gold Ring", stashId: 8 }] };
    expect(planPlayerGive(giver, {}, { kind: "equipment", name: "Gold Ring", stashId: 8 })).toEqual({
      from: { dmEquipment: [legacy], wornItems: [{ name: "Gold Ring" }] },
      to: { dmEquipment: [ring] },
      stashId: 8,
    });
  });

  it("null when the giver does not hold it", () => {
    expect(planPlayerGive({ dmEquipment: [blade] }, {}, { kind: "equipment", name: "Frost Blade", stashId: 99 })).toBeNull();
    // A quest item is not equipment.
    expect(planPlayerGive({ questItems: [{ name: "Frost Blade", stashId: 7 }] }, {}, { kind: "equipment", name: "Frost Blade", stashId: 7 })).toBeNull();
  });
});

describe("planPlayerGive: the pack", () => {
  const TORCH = "aaaaaaaaaaa1";
  const ROPE = "aaaaaaaaaaa2";
  const giver = {
    inventory: [
      { id: TORCH, name: "Torch", description: "", quantity: 5 },
      { id: ROPE, name: "Rope", description: "50 ft", quantity: 1 },
    ],
  };

  it("gives the whole stack by default", () => {
    expect(planPlayerGive(giver, {}, { kind: "inventory", rowId: ROPE })).toEqual({
      from: { inventory: [{ id: TORCH, name: "Torch", description: "", quantity: 5 }] },
      to: { inventory: [fresh({ name: "Rope", description: "50 ft", quantity: 1 })] },
      packName: "Rope",
    });
  });

  it("gives part of a stack and leaves the rest", () => {
    expect(planPlayerGive(giver, {}, { kind: "inventory", rowId: TORCH, count: 2 })).toEqual({
      from: { inventory: [{ id: TORCH, name: "Torch", description: "", quantity: 3 }, { id: ROPE, name: "Rope", description: "50 ft", quantity: 1 }] },
      to: { inventory: [fresh({ name: "Torch", description: "", quantity: 2 })] },
      packName: "Torch",
    });
  });

  it("adds onto a recipient's row with the same name and description, else appends", () => {
    const recipient = {
      inventory: [
        { name: "Torch", description: "Pine", quantity: 1 },
        { name: "Torch", description: "", quantity: 4 },
      ],
    };
    expect(planPlayerGive(giver, recipient, { kind: "inventory", rowId: TORCH, count: 3 })?.to).toEqual({
      inventory: [
        { name: "Torch", description: "Pine", quantity: 1 },
        { name: "Torch", description: "", quantity: 7 },
      ],
    });
    expect(planPlayerGive(giver, recipient, { kind: "inventory", rowId: ROPE })?.to).toEqual({
      inventory: [...recipient.inventory, fresh({ name: "Rope", description: "50 ft", quantity: 1 })],
    });
  });

  it("never stacks past the cap: what does not fit is a new row", () => {
    const max = INVENTORY_LIMITS.quantity;
    const recipient = { inventory: [{ name: "Torch", description: "", quantity: max - 1 }] };
    expect(planPlayerGive(giver, recipient, { kind: "inventory", rowId: TORCH, count: 3 })?.to).toEqual({
      inventory: [
        { name: "Torch", description: "", quantity: max },
        fresh({ name: "Torch", description: "", quantity: 2 }),
      ],
    });
  });

  it("null for an id the pack does not have", () => {
    expect(planPlayerGive(giver, {}, { kind: "inventory", rowId: "cccccccccccc" })).toBeNull();
    expect(planPlayerGive({ inventory: [{ name: "Torch", description: "", quantity: 5 }] }, {}, { kind: "inventory", rowId: TORCH })).toBeNull();
  });

  it("null for more than the stack holds", () => {
    expect(planPlayerGive(giver, {}, { kind: "inventory", rowId: TORCH, count: 6 })).toBeNull();
  });

  it("marks a free pick, so the give and the theft refuse it; a row without a ref or the marker is no free pick", () => {
    const club = { kind: "weapon" as const, name: "Club" };
    const from = {
      inventory: [
        { id: "bbbbbbbbbbb1", name: "Club", description: "", quantity: 1, ref: club, free: true },
        { id: "bbbbbbbbbbb2", name: "Club", description: "", quantity: 1, ref: club },
        { id: "bbbbbbbbbbb3", name: "Note", description: "", quantity: 1, free: true },
      ],
    };
    expect(planPlayerGive(from, {}, { kind: "inventory", rowId: "bbbbbbbbbbb1" })?.freePick).toBe(true);
    expect(planPlayerGive(from, {}, { kind: "inventory", rowId: "bbbbbbbbbbb2" })?.freePick).toBeUndefined();
    expect(planPlayerGive(from, {}, { kind: "inventory", rowId: "bbbbbbbbbbb3" })?.freePick).toBeUndefined();
  });
});

// The recipient's new row gets its own id; the giver's row keeps its id and
// every other key.
describe("planPlayerGive: row ids", () => {
  const ROPE = "aaaaaaaaaaaa";
  const TORCH = "bbbbbbbbbbbb";
  const rope = { name: "Rope", description: "", quantity: 1, id: ROPE };
  const torch = { name: "Torch", description: "Dry", quantity: 4, id: TORCH, future: { lit: false } };

  it("moves the row with the id wherever it is in the giver's pack", () => {
    const plan = planPlayerGive({ inventory: [rope, torch] }, {}, { kind: "inventory", rowId: TORCH });
    expect(plan?.from).toEqual({ inventory: [rope] });
    expect(plan?.to).toEqual({ inventory: [fresh({ name: "Torch", description: "Dry", quantity: 4 })] });
    expect(plan?.packName).toBe("Torch");
  });

  it("a partial give keeps the giver row's id and unknown keys; the recipient's new row has a fresh id of its own", () => {
    const plan = planPlayerGive({ inventory: [rope, torch] }, {}, { kind: "inventory", rowId: TORCH, count: 1 });
    expect(plan?.from).toEqual({ inventory: [rope, { ...torch, quantity: 3 }] });
    expect(plan?.to).toEqual({ inventory: [fresh({ name: "Torch", description: "Dry", quantity: 1 })] });
    const given = plan?.to.inventory;
    expect(Array.isArray(given) && given[0].id).not.toBe(TORCH);
  });

  it("a recipient's stack it joins keeps its own id", () => {
    const theirs = { name: "Torch", description: "Dry", quantity: 2, id: "dddddddddddd" };
    const plan = planPlayerGive({ inventory: [rope, torch] }, { inventory: [theirs] }, { kind: "inventory", rowId: TORCH, count: 3 });
    expect(plan?.from).toEqual({ inventory: [rope, { ...torch, quantity: 1 }] });
    expect(plan?.to).toEqual({ inventory: [{ ...theirs, quantity: 5 }] });
  });
});
