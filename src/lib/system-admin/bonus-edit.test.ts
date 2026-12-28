import { describe, expect, it } from "vitest";
import { bonusesToStore, editableBonuses, wholeAmount } from "./bonus-edit";

describe("editableBonuses", () => {
  it("reads text lines as rows and notes, and the structured form as it is", () => {
    expect(editableBonuses(["+2 Strength", "Starting Gold: 10"])).toEqual({
      bonuses: [{ stat: "Strength", value: 2 }],
      notes: ["Starting Gold: 10"],
    });
    const structured = { bonuses: [{ stat: "Wisdom", value: -1 }], notes: ["Darkvision"] };
    expect(editableBonuses(structured)).toEqual(structured);
    expect(editableBonuses(undefined)).toEqual({ bonuses: [], notes: [] });
  });

  it("keeps a row whose stat is not picked yet as a row in a field kept as lines", () => {
    expect(editableBonuses(bonusesToStore({ bonuses: [{ stat: "", value: 1 }], notes: [] }, true))).toEqual({
      bonuses: [{ stat: "", value: 1 }],
      notes: [],
    });
  });
});

describe("bonusesToStore", () => {
  const next = { bonuses: [{ stat: "Insight", value: 2 }], notes: [] };
  it("stores the structured form after an edit", () => {
    expect(bonusesToStore(next, false)).toBe(next);
  });
  it("stores text lines for a field kept as lines (the Void stages)", () => {
    expect(bonusesToStore(next, true)).toEqual(["+2 Insight"]);
  });
});

describe("wholeAmount", () => {
  it("cuts a typed fraction to a whole number and reads nothing as 0", () => {
    expect(wholeAmount("2.7")).toBe(2);
    expect(wholeAmount("-1")).toBe(-1);
    expect(wholeAmount("")).toBe(0);
    expect(wholeAmount("abc")).toBe(0);
  });
});
