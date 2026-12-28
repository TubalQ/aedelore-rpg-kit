import { describe, expect, it } from "vitest";
import {
  addRelationshipPatch,
  isRelationType,
  relationColor,
  restoreRelationshipPatch,
  updateRelationshipPatch,
} from "./relationships";

const rel = (name: string, archived = false) => ({ name, relation: "Neutral", notes: "", archived });

describe("relationships", () => {
  it("adds a trimmed name last and refuses a blank one", () => {
    expect(addRelationshipPatch([rel("A")], "  Bo ", "Ally")).toEqual({
      relationships: [rel("A"), { name: "Bo", relation: "Ally", notes: "", archived: false }],
    });
    expect(addRelationshipPatch([], "   ", "Ally")).toBeNull();
  });

  it("changes only the relationship at the index", () => {
    expect(updateRelationshipPatch([rel("A"), rel("B")], 1, { notes: "owes me" }).relationships).toEqual([
      rel("A"),
      { ...rel("B"), notes: "owes me" },
    ]);
  });

  it("restores by the place in the archived list", () => {
    const list = [rel("A", true), rel("B"), rel("C", true)];
    expect(restoreRelationshipPatch(list, 1)?.relationships).toEqual([rel("A", true), rel("B"), rel("C")]);
    expect(restoreRelationshipPatch(list, 2)).toBeNull();
  });

  it("knows the relation kinds and colors them", () => {
    expect(isRelationType("Mentor")).toBe(true);
    expect(isRelationType("Pen pal")).toBe(false);
    expect(relationColor("Friend")).toBe("text-accent-green");
    expect(relationColor("Rival")).toBe("text-accent-red");
    expect(relationColor("Student")).toBe("text-accent-blue");
    expect(relationColor("Business")).toBe("text-text-faint");
  });
});
