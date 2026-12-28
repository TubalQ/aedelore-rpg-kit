import { describe, expect, it } from "vitest";
import { INVENTORY_LIMITS, PACK_ROW_ID_PATTERN } from "@/lib/schemas/character";
import { addToPack, findPackRow } from "./pack";

// Rows carry an id (and keys a newer release wrote). What has
// one keeps it; a row addToPack creates gets a fresh one (release B).

const ANY_ID = expect.stringMatching(PACK_ROW_ID_PATTERN);

const ROPE_ID = "aaaaaaaaaaaa";
const TORCH_ID = "bbbbbbbbbbbb";

describe("findPackRow", () => {
  const pack = [
    { name: "Rope", description: "", quantity: 1, id: ROPE_ID },
    { name: "Torch", description: "Dry", quantity: 3, id: TORCH_ID },
  ];

  it("finds the row by its id wherever it is in the pack", () => {
    expect(findPackRow(pack, { rowId: TORCH_ID })).toEqual({ index: 1, item: pack[1] });
    expect(findPackRow([...pack].reverse(), { rowId: TORCH_ID })).toEqual({ index: 0, item: pack[1] });
  });

  it("finds nothing when no row has the id, not even a row with the same name", () => {
    const other = [{ name: "Torch", description: "Dry", quantity: 3, id: "cccccccccccc" }];
    expect(findPackRow(other, { rowId: TORCH_ID })).toBeNull();
    expect(findPackRow([{ name: "Torch", description: "Dry", quantity: 3 }], { rowId: TORCH_ID })).toBeNull();
  });

  it("the id is the row: an edited row is still found", () => {
    const edited = [{ name: "Lantern", description: "Wet", quantity: 3, id: TORCH_ID }];
    expect(findPackRow(edited, { rowId: TORCH_ID })?.item.name).toBe("Lantern");
  });
});

describe("addToPack keeps the rows it does not add", () => {
  it("a stack it joins keeps its id and every other key", () => {
    const pack = [{ name: "Rope", description: "", quantity: 1, id: ROPE_ID, future: { x: 1 } }];
    expect(addToPack(pack, { name: "Rope", description: "", quantity: 1 }, 2)).toEqual([
      { name: "Rope", description: "", quantity: 3, id: ROPE_ID, future: { x: 1 } },
    ]);
  });

  it("rows it passes by stay the same objects", () => {
    const pack = [{ name: "Rope", description: "", quantity: 1, id: ROPE_ID }, { bad: true }];
    const out = addToPack(pack, { name: "Torch", description: "", quantity: 1 }, 1);
    expect(out[0]).toBe(pack[0]);
    expect(out[1]).toBe(pack[1]);
  });

  it("a new row takes what the thing is and a fresh id, never the id or other keys of the row it came from", () => {
    const given = { name: "Torch", description: "", quantity: 4, id: TORCH_ID, ref: { kind: "weapon" as const, name: "Club" } };
    const fromGiver = { ...given, future: 1 };
    const out = addToPack([], fromGiver, 2);
    expect(out).toEqual([{ name: "Torch", description: "", quantity: 2, ref: { kind: "weapon", name: "Club" }, id: ANY_ID }]);
    expect(out[0].id).not.toBe(TORCH_ID);
  });

  it("an item that brings an id the pack already has gets a fresh one", () => {
    const pack = [{ name: "Rope", description: "", quantity: 1, id: TORCH_ID }];
    const out = addToPack(pack, { name: "Torch", description: "", quantity: 1, id: TORCH_ID }, 1);
    expect(out[0]).toBe(pack[0]);
    expect(out[1]).toEqual({ name: "Torch", description: "", quantity: 1, id: ANY_ID });
    expect(out[1].id).not.toBe(TORCH_ID);
  });

  it("gives every new row an id no row in the pack has, also when a stack splits at the cap", () => {
    const pack = [{ name: "Rope", description: "", quantity: 1, id: ROPE_ID }, { name: "Chalk", description: "", quantity: 1 }];
    const out = addToPack(pack, { name: "Arrow", description: "", quantity: 1 }, INVENTORY_LIMITS.quantity * 2 + 1);
    expect(out.slice(0, 2)).toEqual(pack);
    const fresh = out.slice(2).map((r) => r.id);
    expect(fresh).toEqual([ANY_ID, ANY_ID, ANY_ID]);
    expect(new Set([ROPE_ID, ...fresh]).size).toBe(4);
  });

  it("without ids, adds and splits at the cap as before; the row it joins gets no id, the new one does", () => {
    const pack = [{ name: "Arrow", description: "", quantity: INVENTORY_LIMITS.quantity - 1 }];
    expect(addToPack(pack, { name: "Arrow", description: "", quantity: 1 }, 3)).toEqual([
      { name: "Arrow", description: "", quantity: INVENTORY_LIMITS.quantity },
      { name: "Arrow", description: "", quantity: 2, id: ANY_ID },
    ]);
  });
});

// A purchase and a piece taken off (anyDescription) join a
// row of the same thing whatever its description says; a give or a steal
// (without the option) only one with the same description.
describe("addToPack with anyDescription", () => {
  const club = { kind: "weapon" as const, name: "Club" };
  const noted = { name: "Club", description: "Grandad's", quantity: 1, id: TORCH_ID, future: { x: 1 }, ref: club };

  it("joins a row with a description, which keeps its description, id and every other key", () => {
    expect(addToPack([noted], { name: "Club", description: "", quantity: 1, ref: club }, 2, { anyDescription: true })).toEqual([{ ...noted, quantity: 3 }]);
  });

  it("without it, makes a new row as before (give and steal)", () => {
    expect(addToPack([noted], { name: "Club", description: "", quantity: 1, ref: club }, 1)).toEqual([
      noted,
      { name: "Club", description: "", quantity: 1, ref: club, id: ANY_ID },
    ]);
  });

  it("fills a row with the same description first, then the others in pack order, then splits at the cap", () => {
    const full = { ...noted, quantity: INVENTORY_LIMITS.quantity - 1 };
    const other = { name: "Club", description: "Spare", quantity: INVENTORY_LIMITS.quantity - 1, ref: club };
    const plain = { name: "Club", description: "", quantity: INVENTORY_LIMITS.quantity - 1, id: ROPE_ID, ref: club };
    const out = addToPack([full, other, plain], { name: "Club", description: "", quantity: 1, ref: club }, 4, { anyDescription: true });
    expect(out).toEqual([
      { ...full, quantity: INVENTORY_LIMITS.quantity },
      { ...other, quantity: INVENTORY_LIMITS.quantity },
      { ...plain, quantity: INVENTORY_LIMITS.quantity },
      { name: "Club", description: "", quantity: 1, ref: club, id: ANY_ID },
    ]);
  });

  it("still needs the same name, gear reference and starting marker", () => {
    const item = { name: "Club", description: "", quantity: 1, ref: club };
    const damaged = { ...noted, ref: { ...club, hp: 1 } };
    const starting = { ...noted, starting: true };
    const plainRow = { name: "Club", description: "Grandad's", quantity: 1 };
    for (const row of [damaged, starting, plainRow]) {
      expect(addToPack([row], item, 1, { anyDescription: true })).toEqual([row, { ...item, id: ANY_ID }]);
    }
    expect(addToPack([noted], { ...item, starting: true }, 1, { anyDescription: true })).toEqual([noted, { ...item, starting: true, id: ANY_ID }]);
  });
});

describe("addToPack with free picks", () => {
  const club = { kind: "weapon" as const, name: "Club" };
  const owned = { id: ROPE_ID, name: "Club", description: "", quantity: 1, ref: club };
  const starting = { id: TORCH_ID, name: "Club", description: "", quantity: 1, ref: club, starting: true as const };
  const free = { name: "Club", description: "", quantity: 1, ref: club, free: true as const };

  it("never stacks a free pick with an owned or a starting row, nor an owned piece with a free row", () => {
    const out = addToPack([owned, starting], free, 1, { anyDescription: true });
    expect(out).toEqual([owned, starting, { ...free, id: ANY_ID }]);
    expect(addToPack(out, { ...owned, id: undefined }, 1, { anyDescription: true }).map((r) => r.quantity)).toEqual([2, 1, 1]);
  });

  it("stacks free picks of the same piece with each other", () => {
    const out = addToPack([{ ...free, id: ROPE_ID, description: "Mine" }], free, 2, { anyDescription: true });
    expect(out).toEqual([{ ...free, id: ROPE_ID, description: "Mine", quantity: 3 }]);
  });

  it("keeps the marker on a new row, and only on a row with a gear reference", () => {
    expect(addToPack([], { ...free, id: ROPE_ID }, 1)).toEqual([{ ...free, id: ANY_ID }]);
    expect(addToPack([], { name: "Rope", description: "", quantity: 1, free: true }, 1)).toEqual([{ name: "Rope", description: "", quantity: 1, id: ANY_ID }]);
  });
});
