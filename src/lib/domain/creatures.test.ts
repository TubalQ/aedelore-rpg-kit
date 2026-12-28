import { describe, expect, it } from "vitest";
import { creatures } from "@/lib/schemas/system-data";
import {
  creatureBandIssues,
  creatureForPage,
  creatureProblems,
  creatureSvIssues,
  diceAverage,
  findCreature,
  findMorale,
  findTier,
  localizeCreature,
  signed,
  withMorales,
  withTiers,
} from "./creatures";

const data = creatures.parse({
  wiki: { book: "bestiary", after: "Threat Level" },
  notes: [],
  tiers: [
    {
      id: "moderate",
      labelSv: "Måttlig",
      labelEn: "Moderate",
      hp: { min: 12, max: 20 },
      armorHp: { min: 2, max: 4 },
      atk: 2,
      damage: { min: "1d6", max: "1d10" },
      dodge: 2,
      parry: 3,
      toughness: 1,
    },
    { id: "catastrophic", labelEn: "Catastrophic", hp: null, armorHp: null, atk: null, damage: null, dodge: null, parry: null, toughness: null },
  ],
  morales: [{ id: "high", labelSv: "Hög", labelEn: "High" }],
  creatures: [
    {
      slug: "cult-soldier",
      name: "Cult Soldier",
      tier: "moderate",
      swarmTier: null,
      hp: 12,
      armor: { name: "Leather", hp: 3 },
      attacks: [{ name: "Spear", atk: 2, damage: "1d6", range: 2, note: null }],
      reactions: { dodge: 2, parry: 3, toughness: 1, block: null },
      traits: [],
      morale: "high",
      victory: null,
    },
    {
      slug: "deep-kraken",
      name: "Deep Kraken",
      tier: "catastrophic",
      swarmTier: null,
      hp: null,
      armor: null,
      attacks: [],
      reactions: { dodge: 5, parry: 7, toughness: 5, block: null },
      traits: [],
      morale: "high",
      victory: "Flee to shallow water.",
    },
  ],
});
const [soldier, kraken] = data.creatures;
const moderate = findTier(data, "moderate");
const catastrophic = findTier(data, "catastrophic");

describe("diceAverage", () => {
  it.each([
    ["1d6", 3.5],
    ["2d6+2", 9],
    ["3d8", 13.5],
    ["1d10-1", 4.5],
    [" 2d10 ", 11],
  ])("%s averages %d", (expr, avg) => {
    expect(diceAverage(expr)).toBe(avg);
  });

  it.each(["", "d6", "2d", "a lot", "2d6+x"])("%j is no dice", (expr) => {
    expect(diceAverage(expr)).toBeNull();
  });
});

describe("creatureBandIssues", () => {
  it("finds nothing for a creature inside every band, on the typical reactions", () => {
    expect(creatureBandIssues(soldier, moderate)).toEqual([]);
  });

  it("warns for HP, armor HP and ATK outside the tier, and notes damage outside it", () => {
    const strong = {
      ...soldier,
      hp: 30,
      armor: { name: "Plate", hp: 9 },
      attacks: [{ name: "Axe", atk: 4, damage: "2d8+2", range: 1, note: null }],
    };
    const issues = creatureBandIssues(strong, moderate);
    expect(issues.filter((i) => i.severity === "warning").map((i) => i.field)).toEqual(["hp", "armorHp", "atk"]);
    expect(issues.find((i) => i.field === "damage")).toMatchObject({
      severity: "note",
      attack: 0,
      message: "Axe: damage 2d8+2 (avg 11) is outside Moderate (1d6-1d10).",
    });
  });

  it("notes, without warning, a reaction that differs from the tier's typical value", () => {
    const quick = { ...soldier, reactions: { ...soldier.reactions, dodge: 4 } };
    expect(creatureBandIssues(quick, moderate)).toEqual([{ field: "dodge", severity: "note", message: "dodge +4, typical for Moderate is +2." }]);
  });

  it("warns for a missing HP in a tier with an HP band", () => {
    expect(creatureBandIssues({ ...soldier, hp: null }, moderate).map((i) => i.field)).toEqual(["hp"]);
  });

  it("asks a tier without an HP cap for a victory condition, and is satisfied by one", () => {
    expect(creatureBandIssues(kraken, catastrophic)).toEqual([]);
    expect(creatureBandIssues({ ...kraken, victory: null }, catastrophic).map((i) => i.field)).toEqual(["victory"]);
  });

  it("checks nothing against an unknown tier", () => {
    expect(creatureBandIssues(soldier, findTier(data, "missing"))).toEqual([]);
    expect(findTier(data, null)).toBeUndefined();
  });
});

describe("lookups", () => {
  it("finds a creature by slug or by name, in any case", () => {
    expect(findCreature(data, "deep-kraken")?.name).toBe("Deep Kraken");
    expect(findCreature(data, "  cult SOLDIER ")?.slug).toBe("cult-soldier");
    expect(findCreature(data, "Kraken")).toBeUndefined();
  });

  it("gives a wiki page its creature only in the bestiary's book", () => {
    expect(creatureForPage(data, "bestiary", "deep-kraken")?.name).toBe("Deep Kraken");
    expect(creatureForPage(data, "the-guide", "deep-kraken")).toBeUndefined();
    expect(creatureForPage(data, "bestiary", "unknown")).toBeUndefined();
    expect(creatureForPage({ ...data, wiki: { book: "", after: "" } }, "", "deep-kraken")).toBeUndefined();
  });

  it("finds a morale level and writes signed values", () => {
    expect(findMorale(data, "high")?.labelSv).toBe("Hög");
    expect([signed(2), signed(0), signed(-1)]).toEqual(["+2", "+0", "-1"]);
  });
});

describe("creatureProblems", () => {
  it("blocks saving for an empty or repeated slug, tier id or morale id", () => {
    const bad = {
      ...data,
      tiers: [...data.tiers, { ...data.tiers[0] }],
      morales: [...data.morales, { id: "" }],
      creatures: [...data.creatures, { ...soldier }, { ...soldier, slug: "" }],
    };
    expect(creatureProblems(bad)).toEqual([
      'The tier "moderate" is listed twice.',
      "A morale level has no ID.",
      'The creature "cult-soldier" is listed twice.',
      "A creature has no slug.",
    ]);
    expect(creatureProblems(data)).toEqual([]);
  });

  it("names a creature whose tier, swarm tier or morale the document does not define", () => {
    const bad = { ...data, creatures: [{ ...soldier, tier: "low", swarmTier: "huge", morale: "brave" }] };
    expect(creatureProblems(bad)).toEqual([
      'Cult Soldier: tier "low" is not one of the tiers.',
      'Cult Soldier: swarm tier "huge" is not one of the tiers.',
      'Cult Soldier: morale "brave" is not one of the morale levels.',
    ]);
  });
});

describe("renaming a tier or morale id", () => {
  it("takes the creatures with the old id along, also as swarm tier", () => {
    const swarming = { ...data, creatures: [{ ...soldier, swarmTier: "catastrophic" }, kraken] };
    const tiers = swarming.tiers.map((t) => (t.id === "catastrophic" ? { ...t, id: "doom" } : t));
    const next = withTiers(swarming, tiers);
    expect(next.tiers).toBe(tiers);
    expect(next.creatures.map((c) => [c.tier, c.swarmTier])).toEqual([["moderate", "doom"], ["doom", null]]);
    expect(creatureProblems(next)).toEqual([]);
  });

  it("leaves the creatures alone when a tier is added, removed or renamed to an id already there", () => {
    const added = [...data.tiers, { ...data.tiers[0], id: "new" }];
    expect(withTiers(data, added).creatures).toBe(data.creatures);
    expect(withTiers(data, data.tiers.slice(1)).creatures).toBe(data.creatures);
    const clash = data.tiers.map((t) => (t.id === "catastrophic" ? { ...t, id: "moderate" } : t));
    expect(withTiers(data, clash).creatures).toBe(data.creatures);
  });

  it("takes the creatures along when a morale id is renamed", () => {
    const next = withMorales(data, [{ id: "brave", labelEn: "Brave" }]);
    expect(next.creatures.map((c) => c.morale)).toEqual(["brave", "brave"]);
  });
});

describe("the Swedish texts of a creature", () => {
  const sv = {
    ...soldier,
    nameSv: "Kultsoldat",
    armor: { name: "Leather", nameSv: "Läder", hp: 3 },
    attacks: [{ ...soldier.attacks[0], nameSv: "Spjut", noteSv: "Når två steg." }],
    traits: ["Fanatic", "Drilled"],
    traitsSv: ["Fanatisk", "Drillad"],
    victorySv: "Bryt deras tro.",
  };

  it("shows the Swedish texts in Swedish and the English ones in English", () => {
    const shown = localizeCreature(sv, "sv", {});
    expect(shown).toMatchObject({ name: "Kultsoldat", armor: { name: "Läder", hp: 3 }, traits: ["Fanatisk", "Drillad"], victory: "Bryt deras tro." });
    expect(shown.attacks[0]).toMatchObject({ name: "Spjut", note: "Når två steg.", atk: 2, damage: "1d6" });
    expect(localizeCreature(sv, "en", {})).toBe(sv);
    expect(localizeCreature(soldier, "sv", {})).toEqual(soldier);
  });

  it("shows the English text for a blank Swedish one, and the traits as one list", () => {
    const shown = localizeCreature({ ...sv, nameSv: "  ", traitsSv: [" "], attacks: [{ ...sv.attacks[0], nameSv: "" }] }, "sv", {});
    expect(shown.name).toBe("Cult Soldier");
    expect(shown.traits).toEqual(["Fanatic", "Drilled"]);
    expect(shown.attacks[0].name).toBe("Spear");
    // One Swedish trait replaces the whole list; the English ones are not mixed in.
    expect(localizeCreature({ ...sv, traitsSv: ["Fanatisk"] }, "sv", {}).traits).toEqual(["Fanatisk"]);
  });

  it("finds a creature by its Swedish name too, the English name first", () => {
    const both = { ...data, creatures: [{ ...kraken, nameSv: "Cult Soldier" }, { ...soldier, nameSv: "Kultsoldat" }] };
    expect(findCreature(both, "kultsoldat")?.slug).toBe("cult-soldier");
    expect(findCreature(both, "cult soldier")?.slug).toBe("cult-soldier");
  });

  it("warns when the Swedish trait list is not as long as the English one", () => {
    expect(creatureSvIssues(sv)).toEqual([]);
    expect(creatureSvIssues(soldier)).toEqual([]);
    expect(creatureSvIssues({ ...sv, traitsSv: ["Fanatisk"] })).toEqual([
      "Swedish traits: 1 of them, the English list has 2. Swedish readers see only the Swedish list.",
    ]);
  });
});
