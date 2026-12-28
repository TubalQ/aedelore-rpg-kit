import { describe, expect, it } from "vitest";
import { attributeNamesOf, attributeRows, buildAttributesKind, pickLabels, skillRows, type AttrKind } from "./attributes-kind";

const kind: AttrKind = {
  attributeNames: ["Strength", "Agility"],
  attributes: { Strength: { name: "Strength", description: "Might", minValue: 0, maxValue: 5 } },
  skillNames: ["Climb", "Stealth"],
  skills: { Climb: { name: "Climb", attribute: "Strength", description: "" } },
  freePointsTotal: 10,
};

describe("pickLabels", () => {
  it("keeps the trimmed labels and short form that are filled in", () => {
    expect(pickLabels({ labelSv: " Styrka ", labelEn: "", abbr: "Str" })).toEqual({ labelSv: "Styrka", abbr: "Str" });
    expect(pickLabels({})).toEqual({});
  });
});

describe("attributeRows and skillRows", () => {
  it("give a row per name in order, an empty one where the record is missing", () => {
    expect(attributeRows(kind)).toEqual([
      { name: "Strength", description: "Might", minValue: 0, maxValue: 5 },
      { name: "Agility", description: "", minValue: 0, maxValue: 0 },
    ]);
    expect(skillRows(kind)).toEqual([
      { name: "Climb", attribute: "Strength", description: "" },
      { name: "Stealth", attribute: "", description: "" },
    ]);
    expect(attributeRows({})).toEqual([]);
  });
});

describe("attributeNamesOf", () => {
  it("lists the trimmed names that are filled in", () => {
    expect(attributeNamesOf([{ name: " Strength " }, { name: "" }, {}])).toEqual(["Strength"]);
  });
});

describe("buildAttributesKind", () => {
  it("rebuilds both records and derives each attribute's skills from the skill list", () => {
    const out = buildAttributesKind(kind, attributeRows(kind), [
      { name: "Climb", attribute: "Strength", description: "", abbr: "Clm" },
      { name: "Lift", attribute: "Strength" },
      { name: "Stealth", attribute: "Agility" },
    ]);
    expect(out.problems).toEqual([]);
    expect(out.value.attributeNames).toEqual(["Strength", "Agility"]);
    expect(out.value.skillNames).toEqual(["Climb", "Lift", "Stealth"]);
    expect(out.value.freePointsTotal).toBe(10);
    const attributes = out.value.attributes as AttrKind["attributes"];
    expect(attributes?.Strength).toEqual({ name: "Strength", description: "Might", minValue: 0, maxValue: 5, skills: ["Climb", "Lift"] });
    expect(attributes?.Agility.skills).toEqual(["Stealth"]);
    const skills = out.value.skills as AttrKind["skills"];
    expect(skills?.Climb).toEqual({ name: "Climb", abbr: "Clm", attribute: "Strength", description: "" });
  });

  it("applies a rules scalar", () => {
    expect(buildAttributesKind(kind, [], [], { xpPerPoint: 3 }).value.xpPerPoint).toBe(3);
  });

  it("reports empty and repeated names of both lists", () => {
    const out = buildAttributesKind(kind, [{ name: "" }], [{ name: "Climb" }, { name: "Climb" }]);
    expect(out.problems).toEqual(["Attribute 1 needs a name.", 'Skill "Climb" appears more than once.']);
  });
});
