import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api/client";
import type { Field } from "./spec-types";
import { blankEntry, blankListItem, optionSourcesFrom, orderChanged, rowNames, saveErrorMessage } from "./editor-values";

const fields: Field[] = [
  { key: "name", label: "Name", type: "text" },
  { key: "hp", label: "HP", type: "number" },
  { key: "magic", label: "Magic", type: "checkbox" },
  { key: "bonuses", label: "Bonuses", type: "bonuses" },
  { key: "tags", label: "Tags", type: "stringlist" },
  { key: "parts", label: "Parts", type: "objectlist", fields: [{ key: "id", label: "ID", type: "text" }] },
  { key: "cost", label: "Cost", type: "object", fields: [{ key: "gold", label: "Gold", type: "number" }] },
];

describe("blankEntry", () => {
  it("gives every field its empty value and fills an object field by field", () => {
    expect(blankEntry(fields)).toEqual({ name: "", hp: 0, magic: false, bonuses: { bonuses: [], notes: [] }, tags: [], parts: [], cost: { gold: 0 } });
  });

  it("starts a bonus field kept as lines as an empty list", () => {
    expect(blankEntry([{ key: "bonuses", label: "Bonuses", type: "bonuses", lines: true }])).toEqual({ bonuses: [] });
  });
});

describe("blankListItem", () => {
  it("starts an object field empty and a bonus list as text", () => {
    expect(blankListItem(fields)).toEqual({ name: "", hp: 0, magic: false, bonuses: "", tags: [], parts: [], cost: {} });
  });
});

describe("rowNames", () => {
  it("reads each row's name, a row without one as empty", () => {
    expect(rowNames([{ name: "Elf" }, { hp: 2 }, null])).toEqual(["Elf", "", ""]);
  });

  it("has no names for anything other than a list", () => {
    expect(rowNames({ name: "Elf" })).toEqual([]);
    expect(rowNames(undefined)).toEqual([]);
  });
});

describe("orderChanged", () => {
  const saved = { steps: [{ name: "One" }, { name: "Two" }] };

  it("is false while the rows stand as saved", () => {
    expect(orderChanged(saved, "steps", [{ name: "One" }, { name: "Two" }])).toBe(false);
  });

  it("sees a moved row", () => {
    expect(orderChanged(saved, "steps", [{ name: "Two" }, { name: "One" }])).toBe(true);
  });

  it("is false without a saved list", () => {
    expect(orderChanged(undefined, "steps", [{ name: "One" }])).toBe(false);
    expect(orderChanged({ steps: "x" }, "steps", [{ name: "One" }])).toBe(false);
  });
});

describe("optionSourcesFrom", () => {
  it("lists attributes then skills, weapon names and body parts", () => {
    expect(
      optionSourcesFrom(
        { attributeNames: ["Strength"], skillNames: ["Stealth"] },
        { weapons: [{ name: "Sword" }] },
        { bodyParts: ["Head"] },
      ),
    ).toEqual({ attributes: ["Strength", "Stealth"], weapons: ["Sword"], bodyparts: ["Head"], classes: [] });
  });

  it("lists the class names", () => {
    expect(optionSourcesFrom(null, undefined, undefined, { names: ["Mage", "Druid"], data: {} }).classes).toEqual(["Mage", "Druid"]);
  });

  it("leaves a kind that did not load empty", () => {
    expect(optionSourcesFrom(null, undefined, undefined)).toEqual({ attributes: [], weapons: [], bodyparts: [], classes: [] });
  });
});

describe("saveErrorMessage", () => {
  it("lists the validation details one per line", () => {
    expect(saveErrorMessage(new ApiError(400, { error: "Invalid", details: ["a", "b"] }))).toBe("a\nb");
  });

  it("shows a coded error in the reader's language, not its details", () => {
    const e = new ApiError(409, {
      error: "in use",
      code: "rulesNamesInUse",
      params: { names: '"Dwarf" (3/0/0)' },
      details: [{ name: "Dwarf", characters: 3, stashEntries: 0, sessions: 0 }],
    });
    expect(saveErrorMessage(e)).toContain('"Dwarf" (3/0/0)');
    expect(saveErrorMessage(e)).not.toContain("[object Object]");
  });

  it("falls back to the error's own message", () => {
    expect(saveErrorMessage(new ApiError(500, { error: "Boom" }))).toBe("Boom");
    expect(saveErrorMessage(new Error("Offline"))).toBe("Offline");
  });

  it("says the save failed for anything else", () => {
    expect(saveErrorMessage("nope")).toBe("Save failed");
  });
});
