import { describe, expect, it } from "vitest";
import { CharacterDataSchema } from "@/lib/schemas/character";
import { SYSTEMS } from "@/systems";
import type { RulesDefinition } from "@/systems/types";
import { computeRest, restRefusal, type ClassTransforms } from "./rest";
import { restResetsStealTry, restSummary } from "@/lib/character/rest-text";

// What a short and a long rest give back, from the rules block. The
// rules here are written out (not the Aedelore seed), so the kit, which
// drops that system, keeps this test.

const base = SYSTEMS.example.rules;
const rules: RulesDefinition = {
  ...base,
  willpower: { min: 0, max: 3, start: 3, longRestGain: 1 },
  rest: {
    short: { hpDice: "1D6", hpFull: false, arcanaGain: 2, arcanaFull: false, weakenedDown: 1, weakenedClear: false, refillTransforms: false },
    long: { hpDice: "", hpFull: true, arcanaGain: 0, arcanaFull: true, weakenedDown: 0, weakenedClear: true, refillTransforms: true },
    bleedingBlocks: true,
  },
};

const sheet = (over: Record<string, unknown> = {}) =>
  CharacterDataSchema.parse({ hp: 5, maxHp: 14, arcana: 3, maxArcana: 16, weakened: 3, willpower: 1, transformState: { active: null, charges: 0, maxCharges: 2 }, ...over });
const four = () => 4;
const druid: ClassTransforms = {
  forms: { bear: { name: "Bear", icon: "", type: "replace", attributes: {}, skills: {}, hp: 20, block: 0, attack: { name: "Claw", damage: "1D6", atk: "+0", range: "" } } },
};

describe("a short rest", () => {
  it("rolls HP up to the max, adds Arcana and takes Weakened down by one, and gives no Willpower or charges", () => {
    const out = computeRest(sheet(), "short", rules, undefined, four);
    expect(out).toEqual({
      ok: true,
      changes: [
        { field: "hp", from: 5, to: 9, dice: "1D6", rolled: 4, max: 14 },
        { field: "arcana", from: 3, to: 5, max: 16 },
        { field: "weakened", from: 3, to: 2 },
      ],
      patch: { hp: 9, arcana: 5, weakened: 2 },
    });
  });

  it("stops at the max and at 0, and leaves out what is already full", () => {
    const out = computeRest(sheet({ hp: 12, arcana: 15, weakened: 0 }), "short", rules, undefined, () => 6);
    expect(out?.ok && out.patch).toEqual({ hp: 14, arcana: 16 });
    const full = computeRest(sheet({ hp: 14, arcana: 16, weakened: 0 }), "short", rules, undefined, four);
    expect(full).toEqual({ ok: true, changes: [], patch: {} });
  });

  it("gives a character without Arcana none", () => {
    const out = computeRest(sheet({ arcana: 0, maxArcana: 0 }), "short", rules, undefined, four);
    expect(out?.ok && out.changes.map((c) => c.field)).toEqual(["hp", "weakened"]);
  });

  it("previews the HP roll without rolling", () => {
    const out = computeRest(sheet(), "short", rules, undefined);
    expect(out?.ok && out.changes[0]).toEqual({ field: "hp", from: 5, to: null, dice: "1D6", max: 14 });
    expect(out?.ok && out.patch.hp).toBeUndefined();
  });
});

describe("a long rest", () => {
  it("fills HP and Arcana, clears Weakened, gives Willpower's long rest gain and refills the charges", () => {
    const out = computeRest(sheet(), "long", rules, druid, four);
    expect(out?.ok && out.patch).toEqual({
      hp: 14,
      arcana: 16,
      weakened: 0,
      willpower: 2,
      transformState: { active: null, charges: 2, maxCharges: 2, originalData: {} },
    });
  });

  it("never takes Willpower past its max, nor lowers one above it", () => {
    expect(computeRest(sheet({ willpower: 3 }), "long", rules, undefined, four)).toMatchObject({ ok: true, patch: { hp: 14 } });
    const above = computeRest(sheet({ willpower: 5 }), "long", rules, undefined, four);
    expect(above?.ok && above.patch.willpower).toBeUndefined();
  });
});

describe("who cannot rest", () => {
  it("refuses a bleeding, a transformed and a downed character", () => {
    expect(computeRest(sheet({ bleed: 1 }), "long", rules, undefined, four)).toEqual({ ok: false, refusal: "bleeding" });
    expect(computeRest(sheet({ transformState: { active: "bear", charges: 0, maxCharges: 2 } }), "short", rules, druid, four)).toEqual({ ok: false, refusal: "transformed" });
    expect(computeRest(sheet({ hp: 0 }), "short", rules, undefined, four)).toEqual({ ok: false, refusal: "down" });
  });

  it("counts a form only of the character's class: a key left from another class neither blocks a rest nor gets charges", () => {
    const exDruid = sheet({ transformState: { active: "bear", charges: 1, maxCharges: 2 } });
    const out = computeRest(exDruid, "long", rules, undefined, four);
    expect(out?.ok && out.changes.map((c) => c.field)).toEqual(["hp", "arcana", "weakened", "willpower"]);
  });

  it("lets a bleeding character rest when the game allows it", () => {
    expect(restRefusal(sheet({ bleed: 2 }), { ...rules, rest: { ...rules.rest!, bleedingBlocks: false } })).toBeNull();
  });

  it("has no rest in a game without rests", () => {
    expect(computeRest(sheet(), "short", { ...rules, rest: undefined }, undefined, four)).toBeNull();
  });
});

describe("the toast", () => {
  const t = (key: string, vars?: Record<string, string | number>) => `${key}${vars ? JSON.stringify(vars) : ""}`;
  it("names the rest, each change and the roll, or that there was nothing to give back", () => {
    const out = computeRest(sheet(), "short", rules, undefined, four);
    const text = restSummary("short", out?.ok ? out.changes : [], t);
    expect(text).toContain("rest.done");
    expect(text).toContain("rest.lineRolled");
    expect(text).toMatch(/rolled.{0,4}4/);
    expect(restSummary("long", [], t)).toContain("rest.nothing");
  });

  it("names a try at stealing given back, also when the rest gave back nothing else", () => {
    const text = restSummary("long", [], t, true);
    expect(text).toContain("rest.done");
    expect(text).toContain("rest.stealResetLine");
    expect(text).not.toContain("rest.nothing");
  });

  it("a long rest gives back a try written as spent, or a bag whose time ran out, and a short rest never does", () => {
    const now = Date.parse("2026-12-12T12:10:00.000Z");
    const spent = sheet({ stealing: { targetId: 2, opened: false, done: true } });
    const ranOut = sheet({ stealing: { targetId: 2, opened: true, done: false, openedAt: "2026-12-12T12:00:00.000Z" } });
    const oldBag = sheet({ stealing: { targetId: 2, opened: true, done: false } });
    const timeLeft = sheet({ stealing: { targetId: 2, opened: true, done: false, openedAt: "2026-12-12T12:08:00.000Z" } });
    expect(restResetsStealTry(spent, "long", 5, now)).toBe(true);
    expect(restResetsStealTry(ranOut, "long", 5, now)).toBe(true);
    expect(restResetsStealTry(oldBag, "long", 5, now)).toBe(true);
    expect(restResetsStealTry(timeLeft, "long", 5, now)).toBe(false);
    expect(restResetsStealTry(ranOut, "long", 15, now)).toBe(false);
    expect(restResetsStealTry(sheet(), "long", 5, now)).toBe(false);
    expect(restResetsStealTry(spent, "short", 5, now)).toBe(false);
  });
});
