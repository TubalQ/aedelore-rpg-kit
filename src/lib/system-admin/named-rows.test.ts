import { describe, expect, it } from "vitest";
import { keyRows, moveRow, positionsChanged } from "./named-rows";

type Row = { name: string; hp?: number };
const byName = (r: Row) => r.name;

describe("keyRows", () => {
  it("keys rows by name in order", () => {
    const out = keyRows<Row>([{ name: "Elf", hp: 4 }, { name: " Dwarf ", hp: 6 }], byName, "Race");
    expect(out.names).toEqual(["Elf", "Dwarf"]);
    expect(out.byName.Dwarf.hp).toBe(6);
    expect(out.problems).toEqual([]);
  });

  it("reports a name typed into an existing one instead of overwriting it", () => {
    const out = keyRows<Row>([{ name: "Elf", hp: 4 }, { name: "Elf", hp: 9 }], byName, "Race");
    expect(out.byName.Elf.hp).toBe(4);
    expect(out.problems).toEqual(['Race "Elf" appears more than once.']);
  });

  it("reports a cleared name instead of deleting the row", () => {
    const out = keyRows<Row>([{ name: "Elf" }, { name: "  " }], byName, "Race");
    expect(out.names).toEqual(["Elf"]);
    expect(out.problems).toEqual(["Race 2 needs a name."]);
  });

  it("calls the key an ID for rows keyed by ID (palettes)", () => {
    const out = keyRows<{ id: string }>([{ id: "" }], (r) => r.id, "Palette", "ID");
    expect(out.problems).toEqual(["Palette 1 needs an ID."]);
  });
});

describe("moveRow", () => {
  it("moves a row up and down, and keeps the others in order", () => {
    expect(moveRow(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(moveRow(["a", "b", "c"], 0, 1)).toEqual(["b", "a", "c"]);
  });

  it("leaves the rows as they are for an index outside the list", () => {
    const rows = ["a", "b"];
    expect(moveRow(rows, 0, -1)).toEqual(rows);
    expect(moveRow(rows, 1, 2)).toEqual(rows);
    expect(moveRow(rows, 1, 1)).not.toBe(rows);
  });
});

describe("positionsChanged", () => {
  const saved = ["Stage One", "Stage Two", "Stage Three", "Stage Four"];

  it("is false for the saved list, and for a row renamed in its place", () => {
    expect(positionsChanged(saved, [...saved])).toBe(false);
    expect(positionsChanged(saved, ["Stage One", "Renamed Stage", "Stage Three", "Stage Four"])).toBe(false);
    expect(positionsChanged(saved, [" stage one", "Stage Two", "Stage Three", "Stage Four"])).toBe(false);
  });

  it("is true when a row moved, or the list got longer or shorter", () => {
    expect(positionsChanged(saved, ["Stage Two", "Stage One", "Stage Three", "Stage Four"])).toBe(true);
    expect(positionsChanged(saved, saved.slice(1))).toBe(true);
    expect(positionsChanged(saved, [...saved, "Beyond"])).toBe(true);
  });
});
