import { describe, expect, it } from "vitest";
import { removedNameLabel, removedNames } from "./removed-names";

const named = (...names: string[]) => ({ names, data: Object.fromEntries(names.map((n) => [n, { name: n }])) });

describe("removedNames", () => {
  it("names the races, classes and religions whose entry the save takes away, a rename too", () => {
    expect(removedNames("races", named("Dwarf", "Orc"), named("Dwarves", "Orc"))).toEqual([{ kind: "races", name: "Dwarf" }]);
    expect(removedNames("classes", named("Mage", "Druid"), named("Druid"))).toEqual([{ kind: "classes", name: "Mage" }]);
    expect(removedNames("religions", named("None"), named("None", "New"))).toEqual([]);
  });

  it("goes by the data entries, which the sheet resolves a name with", () => {
    const listedLess = { names: ["Orc"], data: { Dwarf: {}, Orc: {} } };
    expect(removedNames("races", named("Dwarf", "Orc"), listedLess)).toEqual([]);
  });

  it("names the weapons the save takes away", () => {
    const before = { weapons: [{ name: "Club" }, { name: "Dagger" }] };
    expect(removedNames("weapons", before, { weapons: [{ name: "Dagger" }] })).toEqual([{ kind: "weapons", name: "Club" }]);
  });

  it("names a spell per class, so moving it to another class removes it from the first", () => {
    const before = { Mage: [{ name: "Fireball" }, { name: "Shield" }], Druid: [{ name: "Thorns" }] };
    const after = { Mage: [{ name: "Shield" }], Ranger: [{ name: "Fireball" }] };
    expect(removedNames("spells", before, after)).toEqual([
      { kind: "spells", className: "Mage", name: "Fireball" },
      { kind: "spells", className: "Druid", name: "Thorns" },
    ]);
  });

  it("names the armor pieces, shields, body parts and sorts of worn equipment the armor kind loses", () => {
    const before = {
      armor: [{ name: "Leather Cap" }, { name: "Chainmail" }],
      shields: [{ name: "Small Shield" }],
      bodyParts: ["head", "chest"],
      wearSlots: [{ name: "ring" }, { name: "necklace" }],
      baseAc: 10,
    };
    const after = { armor: [{ name: "Chainmail" }], shields: [{ name: "Buckler" }], bodyParts: ["helm", "chest"], wearSlots: [{ name: "necklace" }], baseAc: 11 };
    expect(removedNames("armor", before, after)).toEqual([
      { kind: "armor", name: "Leather Cap" },
      { kind: "shields", name: "Small Shield" },
      { kind: "bodyParts", name: "head" },
      { kind: "wearSlots", name: "ring" },
    ]);
    expect(removedNames("armor", before, { ...before, baseAc: 12, weights: ["Light"] })).toEqual([]);
  });

  it("counts a list the saved armor value leaves out as removed, and one the live value lacks as none", () => {
    const withoutSorts = { armor: [], shields: [], bodyParts: ["head"] };
    expect(removedNames("armor", { ...withoutSorts, wearSlots: [{ name: "ring" }] }, withoutSorts)).toEqual([{ kind: "wearSlots", name: "ring" }]);
    expect(removedNames("armor", withoutSorts, { ...withoutSorts, wearSlots: [{ name: "ring" }] })).toEqual([]);
  });

  it("names the attributes and skills the attributes kind loses, by their keys", () => {
    const before = { attributeNames: ["Strength"], attributes: { Strength: {}, Wisdom: {} }, skillNames: [], skills: { Stealth: {}, Athletics: {} } };
    const after = { ...before, attributes: { Might: {}, Wisdom: {} }, skills: { Athletics: {} } };
    expect(removedNames("attributes", before, after)).toEqual([
      { kind: "attributes", name: "Strength" },
      { kind: "skills", name: "Stealth" },
    ]);
  });

  it("names a transform form per class, by its key", () => {
    const shape = (forms: string[]) => ({ name: "Shapechange", forms: Object.fromEntries(forms.map((f) => [f, { name: f }])) });
    const before = { Druid: shape(["bear", "wolf"]), Ranger: shape(["hawk"]) };
    expect(removedNames("transforms", before, { Druid: shape(["wolf", "eagle"]), Ranger: shape(["hawk"]) })).toEqual([
      { kind: "transforms", className: "Druid", name: "bear" },
    ]);
    expect(removedNames("transforms", before, { Druid: shape(["bear", "wolf"]) })).toEqual([{ kind: "transforms", className: "Ranger", name: "hawk" }]);
  });

  it("removes nothing for another kind, or when the live value has another shape", () => {
    expect(removedNames("theme", { a: 1 }, {})).toEqual([]);
    expect(removedNames("races", null, named("Orc"))).toEqual([]);
    expect(removedNames("weapons", { weapons: "x" }, { weapons: [] })).toEqual([]);
    expect(removedNames("armor", [], { armor: [] })).toEqual([]);
    expect(removedNames("attributes", "x", { attributes: {}, skills: {} })).toEqual([]);
    expect(removedNames("transforms", null, {})).toEqual([]);
  });
});

describe("removedNameLabel", () => {
  it("shows a spell and a transform form with its class", () => {
    expect(removedNameLabel({ kind: "spells", className: "Mage", name: "Fireball" })).toBe("Mage: Fireball");
    expect(removedNameLabel({ kind: "transforms", className: "Druid", name: "bear" })).toBe("Druid: bear");
    expect(removedNameLabel({ kind: "bodyParts", name: "head" })).toBe("head");
    expect(removedNameLabel({ kind: "weapons", name: "Club" })).toBe("Club");
  });
});
