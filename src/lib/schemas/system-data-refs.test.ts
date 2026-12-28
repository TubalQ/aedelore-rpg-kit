import { describe, expect, it } from "vitest";
import { crossRefErrors, type CrossRefs } from "./system-data";

// Removing something another kind still uses is refused.

const refs: CrossRefs = {
  attributeNames: ["Strength"],
  skillNames: [],
  weaponNames: ["Longsword", "Club"],
  classNames: ["Fighter", "Wizard"],
  shieldNames: ["Buckler"],
  armorNames: ["Leather Cap"],
  bodyParts: ["head"],
  usedBy: {
    weapons: [{ name: "Longsword", by: 'race "Human"' }],
    armor: [{ name: "Leather Cap", by: 'class "Fighter"' }],
    shields: [{ name: "Buckler", by: 'class "Fighter"' }],
    bodyParts: [{ name: "head", by: 'class "Fighter"' }],
    spellClasses: ["Wizard"],
  },
};

describe("cross references both ways", () => {
  it("refuses a weapons list without a starting weapon", () => {
    const { errors } = crossRefErrors("weapons", { weapons: [{ name: "Club", ability: "Strength" }] }, refs);
    expect(errors.join()).toContain('weapon "Longsword" is still the starting weapon of race "Human"');
  });

  it("refuses armor data without used armor, shield or body part", () => {
    const { errors } = crossRefErrors("armor", { armor: [], shields: [], bodyParts: [] }, refs);
    expect(errors).toHaveLength(3);
  });

  it("warns when a class with spells is removed", () => {
    const { warnings } = crossRefErrors("classes", { names: ["Fighter"], data: { Fighter: {} } }, refs);
    expect(warnings.join()).toContain('"Wizard"');
  });

  it("warns when a class a potion names is removed", () => {
    const usedBy = { weapons: [], armor: [], shields: [], bodyParts: [], spellClasses: [], potionClasses: [{ name: "Wizard", by: 'potion "Mana Elixir"' }] };
    const withPotion: CrossRefs = { ...refs, usedBy };
    const { errors, warnings } = crossRefErrors("classes", { names: ["Fighter"], data: { Fighter: {} } }, withPotion);
    expect(errors).toEqual([]);
    expect(warnings).toEqual(['potion "Mana Elixir" names class "Wizard", which this save removes; edit the potions too.']);
  });

  it("lets a save that keeps everything through", () => {
    const { errors } = crossRefErrors("weapons", { weapons: [{ name: "Longsword", ability: "Strength" }] }, refs);
    expect(errors).toEqual([]);
  });
});

describe("worn equipment sorts", () => {
  it("refuses two sorts with the same name", () => {
    const data = { armor: [], shields: [], bodyParts: ["head"], wearSlots: [{ name: "ring", limit: 2 }, { name: "Ring ", limit: 1 }] };
    const { errors } = crossRefErrors("armor", data, { ...refs, usedBy: undefined });
    expect(errors.join()).toContain('the sort "Ring " is listed twice');
  });

  it("accepts distinct sorts", () => {
    const data = { armor: [], shields: [], bodyParts: ["head"], wearSlots: [{ name: "ring", limit: 2 }, { name: "necklace", limit: 1 }] };
    expect(crossRefErrors("armor", data, { ...refs, usedBy: undefined }).errors).toEqual([]);
  });
});
