import { describe, expect, it } from "vitest";
import { creatures, creaturesWrite, creatureWikiBook, crossRefErrors, KIND_SCHEMAS, KIND_WRITE_SCHEMAS, type CrossRefs } from "./system-data";

// The creatures kind: tolerant when it is read (a stored row with one bad
// field keeps everything else), strict when it is saved, and a warning (never
// an error) when a creature has no page in the wiki book.

const tier = {
  id: "low",
  labelSv: "Låg",
  labelEn: "Low",
  hp: { min: 6, max: 12 },
  armorHp: { min: 0, max: 2 },
  atk: 1,
  damage: { min: "1d4", max: "1d6" },
  dodge: 1,
  parry: 1,
  toughness: 0,
};
const boss = { ...tier, id: "boss", hp: null, armorHp: null, atk: null, damage: null, dodge: null, parry: null, toughness: null };
const creature = {
  slug: "blink-dog",
  name: "Blink Dog",
  tier: "low",
  swarmTier: null,
  hp: 8,
  armor: null,
  attacks: [{ name: "Bite", atk: 1, damage: "1d4", range: 1, note: null }],
  reactions: { dodge: 1, parry: 1, toughness: 0, block: null },
  traits: ["Blink"],
  morale: "medium",
  victory: null,
};
const valid = {
  wiki: { book: "bestiary", after: "Threat Level" },
  notes: ["Block only with a shield."],
  swarmSize: 5,
  tiers: [tier, boss],
  morales: [{ id: "medium", labelSv: "Medel", labelEn: "Medium" }],
  creatures: [creature],
};

const noRefs: CrossRefs = { attributeNames: [], skillNames: [], weaponNames: [], classNames: [], shieldNames: [], armorNames: [], bodyParts: [] };
const messages = (data: unknown): string[] => {
  const r = creaturesWrite.safeParse(data);
  return r.success ? [] : r.error.issues.map((i) => i.message);
};

describe("creatures kind: saving is strict", () => {
  it("is the schema a save of the kind goes through", () => {
    expect(KIND_WRITE_SCHEMAS.creatures).toBe(creaturesWrite);
    expect(KIND_SCHEMAS.creatures).toBe(creatures);
  });

  it("accepts a valid value", () => {
    expect(messages(valid)).toEqual([]);
    expect(messages({ ...valid, swarmSize: null })).toEqual([]);
  });

  it("takes the swarm size as a whole number of at least one, or null", () => {
    expect(messages({ ...valid, swarmSize: 0 })).not.toEqual([]);
    expect(messages({ ...valid, swarmSize: 2.5 })).not.toEqual([]);
    const { swarmSize: _n, ...without } = valid;
    expect(messages(without)).not.toEqual([]);
    expect(creatures.parse({ ...valid, swarmSize: "five" }).swarmSize).toBeNull();
  });

  it("refuses a tier, swarm tier or morale level the document does not define", () => {
    const bad = { ...valid, creatures: [{ ...creature, tier: "medium", swarmTier: "huge", morale: "brave" }] };
    const m = messages(bad);
    expect(m).toContain('Blink Dog: tier "medium" is not one of the tiers');
    expect(m).toContain('Blink Dog: swarm tier "huge" is not one of the tiers');
    expect(m).toContain('Blink Dog: morale "brave" is not one of the morale levels');
  });

  it("refuses a tier, morale level or slug listed twice", () => {
    const bad = {
      ...valid,
      tiers: [tier, tier],
      morales: [valid.morales[0], valid.morales[0]],
      creatures: [creature, { ...creature, name: "Other" }],
    };
    expect(messages(bad)).toEqual(
      expect.arrayContaining(['tier "low" is listed twice', 'morale level "medium" is listed twice', 'creature slug "blink-dog" is listed twice']),
    );
  });

  it.each([
    ["a damage that is no dice", { attacks: [{ ...creature.attacks[0], damage: "a lot" }] }],
    ["a slug that is no page slug", { slug: "Blink Dog" }],
    ["a negative HP", { hp: -1 }],
    ["an empty trait", { traits: [" "] }],
    ["an armor without a name", { armor: { name: "", hp: 2 } }],
    ["a text HP", { hp: "8" }],
  ])("refuses %s", (_label, patch) => {
    expect(messages({ ...valid, creatures: [{ ...creature, ...patch }] }).length).toBeGreaterThan(0);
  });

  it("refuses a band whose min is above its max", () => {
    expect(messages({ ...valid, tiers: [{ ...tier, hp: { min: 12, max: 6 } }, boss] })).toContain("min must not be above max");
  });

  it("refuses an empty tier list", () => {
    expect(messages({ ...valid, tiers: [] }).length).toBeGreaterThan(0);
  });
});

describe("creatures kind: reading is tolerant", () => {
  it("keeps the rest of a creature when one field is broken", () => {
    const stored = { ...valid, creatures: [{ ...creature, hp: "many", reactions: "fast", traits: ["Blink", 3] }] };
    const read = creatures.parse(stored);
    expect(read.creatures[0]).toMatchObject({ slug: "blink-dog", hp: null, reactions: { dodge: 0, parry: 0, toughness: 0, block: null }, traits: ["Blink"] });
  });

  it("drops a creature without slug or name and keeps the others", () => {
    const read = creatures.parse({ ...valid, creatures: [{ name: "No slug" }, "junk", creature] });
    expect(read.creatures.map((c) => c.slug)).toEqual(["blink-dog"]);
  });

  it("reads a row from before a field existed with its default", () => {
    const { victory: _v, swarmTier: _s, ...old } = creature;
    const read = creatures.parse({ tiers: [tier], morales: [], creatures: [old] });
    expect(read.creatures[0].victory).toBeNull();
    expect(read.creatures[0].swarmTier).toBeNull();
    expect(read.wiki).toEqual({ book: "", after: "" });
    expect(read.notes).toEqual([]);
    expect(read.swarmSize).toBeNull();
  });

  it("fails for a value that is no object, so the loader takes the seed", () => {
    expect(creatures.safeParse("broken").success).toBe(false);
  });
});

describe("creatures kind: the wiki pages", () => {
  it("warns for a creature whose page the wiki book does not have", () => {
    const r = crossRefErrors("creatures", valid, { ...noRefs, creaturePages: ["wolf"] });
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual(['creature "Blink Dog": the wiki book "bestiary" has no page "blink-dog".']);
  });

  it("is quiet when every creature has its page", () => {
    expect(crossRefErrors("creatures", valid, { ...noRefs, creaturePages: ["blink-dog"] })).toEqual({ errors: [], warnings: [] });
  });

  it("warns once when the wiki has no such book", () => {
    expect(crossRefErrors("creatures", valid, { ...noRefs, creaturePages: null }).warnings).toEqual([
      'creatures: the wiki has no book "bestiary", so no creature has a page.',
    ]);
  });

  it("checks nothing when the pages were not looked up", () => {
    expect(crossRefErrors("creatures", valid, noRefs)).toEqual({ errors: [], warnings: [] });
  });

  it("reads the wiki book a value points at", () => {
    expect(creatureWikiBook(valid)).toBe("bestiary");
    expect(creatureWikiBook({ wiki: { book: "" } })).toBeNull();
    expect(creatureWikiBook(null)).toBeNull();
  });
});

describe("creatures kind: the Swedish texts", () => {
  const sv = {
    ...creature,
    nameSv: "Blinkhund",
    armor: { name: "Hide", nameSv: "Päls", hp: 1 },
    attacks: [{ ...creature.attacks[0], nameSv: "Bett", noteSv: "Biter fast." }],
    traitsSv: ["Blinkar"],
    victorySv: "Jaga bort den.",
  };
  const withSv = { ...valid, wiki: { ...valid.wiki, afterSv: "Hotnivå" }, creatures: [sv] };

  it("keeps every Swedish key when a value is read and when it is saved", () => {
    expect(creatures.parse(withSv)).toMatchObject(withSv);
    expect(creaturesWrite.parse(withSv)).toEqual(withSv);
  });

  it("leaves an absent Swedish key absent, not blank", () => {
    const read = creatures.parse(valid);
    expect(read.wiki).not.toHaveProperty("afterSv");
    for (const key of ["nameSv", "traitsSv", "victorySv"]) expect(read.creatures[0]).not.toHaveProperty(key);
    expect(read.creatures[0].attacks[0]).not.toHaveProperty("nameSv");
    expect(read.creatures[0].attacks[0]).not.toHaveProperty("noteSv");
    expect(creaturesWrite.parse(valid).creatures[0]).not.toHaveProperty("traitsSv");
  });

  it("reads a broken Swedish key as absent and keeps the rest", () => {
    const read = creatures.parse({ ...valid, creatures: [{ ...sv, nameSv: 3, traitsSv: "x", armor: { name: "Hide", nameSv: [], hp: 1 } }] });
    // A caught key is undefined, which JSON (the API, a save) leaves out.
    const json = JSON.parse(JSON.stringify(read)) as typeof read;
    expect(json.creatures[0]).not.toHaveProperty("nameSv");
    expect(json.creatures[0]).not.toHaveProperty("traitsSv");
    expect(json.creatures[0].armor).toEqual({ name: "Hide", hp: 1 });
    expect(read.creatures[0].victorySv).toBe("Jaga bort den.");
  });

  it("refuses a blank Swedish text and an empty Swedish trait list on saving", () => {
    for (const bad of [
      { ...sv, nameSv: "" },
      { ...sv, victorySv: "  " },
      { ...sv, traitsSv: [] },
      { ...sv, traitsSv: [""] },
      { ...sv, armor: { ...sv.armor, nameSv: "" } },
      { ...sv, attacks: [{ ...sv.attacks[0], noteSv: "" }] },
    ]) {
      expect(creaturesWrite.safeParse({ ...valid, creatures: [bad] }).success).toBe(false);
    }
    expect(creaturesWrite.safeParse({ ...valid, wiki: { ...valid.wiki, afterSv: "" } }).success).toBe(false);
  });
});
