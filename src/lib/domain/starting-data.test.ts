import { afterEach, describe, expect, it } from "vitest";
import { arcanaAboveClass, classChangeFill, computeStartingStats, goldForNewChoice, statsForNewChoice } from "./starting-data";
import { getRules } from "./rules";
import { activeSystem } from "@/systems";
import { setSystem } from "@/systems/runtime";
import { RACE_NAMES } from "./races";
import { CLASS_NAMES, CLASSES } from "./classes";

// The religion's worthiness counts, and the start stays on the scale of
// the rules block.

afterEach(() => setSystem(activeSystem));

describe("starting worthiness", () => {
  it("never starts above the scale", () => {
    for (const r of RACE_NAMES) for (const c of CLASS_NAMES) {
      expect(computeStartingStats(r, c).worthiness ?? 0).toBeLessThanOrEqual(getRules().worthiness.max);
    }
  });

  it("follows the rules block's scale and gold cap as edited", () => {
    setSystem({ ...activeSystem, rules: { ...activeSystem.rules, worthiness: { min: -1, max: 1 }, gold: { max: 0 } } });
    for (const r of RACE_NAMES) for (const c of CLASS_NAMES) {
      const s = computeStartingStats(r, c);
      expect(Math.abs(s.worthiness ?? 0)).toBeLessThanOrEqual(1);
      expect(s.gold).toBe(0);
    }
  });

  it("starts a new sheet with gold only; a new choice on a sheet writes no coins", () => {
    const s = computeStartingStats(RACE_NAMES[0], CLASS_NAMES[0]);
    expect([s.silver, s.copper]).toEqual([0, 0]);
    const next = statsForNewChoice(RACE_NAMES[0], CLASS_NAMES[0], null, {});
    expect(next).not.toHaveProperty("gold");
    expect(next).not.toHaveProperty("silver");
    expect(next).not.toHaveProperty("copper");
  });

});

describe("starting arcana", () => {
  it("stops a class's start at its max, for a class row stored before the schema refused one above", () => {
    const name = CLASS_NAMES[0];
    const withArcana = (arcanaMax: number, arcanaStart: number) =>
      setSystem({
        ...activeSystem,
        classes: { ...activeSystem.classes, data: { ...activeSystem.classes.data, [name]: { ...activeSystem.classes.data[name], arcanaMax, arcanaStart } } },
      });
    withArcana(16, 20);
    expect(computeStartingStats(null, name)).toMatchObject({ arcana: 16, maxArcana: 16 });
    withArcana(16, 10);
    expect(computeStartingStats(null, name)).toMatchObject({ arcana: 10, maxArcana: 16 });
    // 0 is no max: the start stays as the class gives it.
    withArcana(0, 5);
    expect(computeStartingStats(null, name)).toMatchObject({ arcana: 5, maxArcana: 0 });
  });
});

describe("a new race or class on an existing sheet", () => {
  it("writes 0 for each potion held that the new class does not start with", () => {
    setSystem({ ...activeSystem, potions: { potions: [{ id: "tonic", name: "Tonic", effect: "", start: 2, max: 0 }] } });
    expect(statsForNewChoice(null, CLASS_NAMES[0], null, { tonic: 5, gone: 3 }).potions).toEqual({ tonic: 2, gone: 0 });
  });

});

describe("arcana on a class change", () => {
  const noArcana = CLASS_NAMES.find((c) => CLASSES[c]?.arcanaMax === 0 && CLASSES[c]?.arcanaStart === 0);
  const arcane = CLASS_NAMES.find((c) => (CLASSES[c]?.arcanaMax ?? 0) > 0);
  /** The save as updateCharacter checks it: after classChangeFill. */
  const filled = (patch: Record<string, unknown>, stored: string) => ({ ...patch, ...classChangeFill(patch, stored, true) });

  it.skipIf(!noArcana || !arcane)("refuses arcana sent with a class that has none, the max the save stores being the new class's", () => {
    const patch = filled({ class: noArcana, arcana: 3 }, arcane!);
    expect(patch.maxArcana).toBe(0);
    expect(arcanaAboveClass(patch, arcane!)).toEqual({ code: "valueAboveMax", field: "arcana", max: 0, maxField: "maxArcana" });
    // Both sent, the max 0: the same.
    expect(arcanaAboveClass({ class: noArcana, arcana: 3, maxArcana: 0 }, arcane!)).not.toBeNull();
  });

  it.skipIf(!noArcana || !arcane)("lets the class alone, arcana 0, a max above 0 and the same class through", () => {
    expect(arcanaAboveClass(filled({ class: noArcana }, arcane!), arcane!)).toBeNull();
    expect(arcanaAboveClass(filled({ class: noArcana, arcana: 0 }, arcane!), arcane!)).toBeNull();
    expect(arcanaAboveClass({ class: noArcana, arcana: 3, maxArcana: 5 }, arcane!)).toBeNull();
    expect(arcanaAboveClass({ class: arcane, arcana: 3, maxArcana: 0 }, arcane!)).toBeNull();
    expect(arcanaAboveClass({ arcana: 3 }, arcane!)).toBeNull();
  });
});

describe("gold on a new race or class (goldForNewChoice)", () => {
  const race = RACE_NAMES[0];
  const startGold = (c: (typeof CLASS_NAMES)[number]): number => computeStartingStats(race, c).gold ?? 0;
  const [poor, rich] = [...CLASS_NAMES].sort((a, b) => startGold(a) - startGold(b)).filter((c, i, all) => i === 0 || i === all.length - 1);
  type Purse = { gold: number; startingGoldOwed: number };
  /** Switches `purse` from one class to the next, as a save does; the purse stays when nothing changes. */
  const switchClass = (purse: Purse, from: (typeof CLASS_NAMES)[number], to: (typeof CLASS_NAMES)[number]): Purse =>
    goldForNewChoice({ race, class: from, ...purse }, { race, class: to }) ?? purse;

  it("adds the difference in starting gold, and changing back gives back what it took", () => {
    const diff = startGold(rich) - startGold(poor);
    expect(diff).toBeGreaterThan(0);
    const there = switchClass({ gold: startGold(poor), startingGoldOwed: 0 }, poor, rich);
    expect(there).toEqual({ gold: startGold(rich), startingGoldOwed: 0 });
    expect(switchClass(there, rich, poor)).toEqual({ gold: startGold(poor), startingGoldOwed: 0 });
  });

  it("never goes below 0: what the gold cannot pay is owed", () => {
    const diff = startGold(rich) - startGold(poor);
    expect(switchClass({ gold: 0, startingGoldOwed: 0 }, rich, poor)).toEqual({ gold: 0, startingGoldOwed: diff });
  });

  it("never gains from buying before switching twice, the poor class first", () => {
    const spent = { gold: Math.max(0, startGold(poor) - 1), startingGoldOwed: 0 };
    expect(switchClass(switchClass(spent, poor, rich), rich, poor)).toEqual(spent);
  });

  it("never gains from buying before switching twice, the rich class first, also when the gold hits 0 on the way", () => {
    const spent = { gold: 1, startingGoldOwed: 0 };
    const poorNow = switchClass(spent, rich, poor);
    expect(poorNow.gold).toBe(0);
    expect(switchClass(poorNow, poor, rich)).toEqual(spent);
    // Loop after loop, never more.
    let purse = spent;
    for (let i = 0; i < 3; i++) purse = switchClass(switchClass(purse, rich, poor), poor, rich);
    expect(purse).toEqual(spent);
  });

  it("gold given while owing pays the debt first, so the character ends as if it had never switched", () => {
    const diff = startGold(rich) - startGold(poor);
    const owing = switchClass({ gold: 1, startingGoldOwed: 0 }, rich, poor);
    // The DM gives 20 gp meanwhile.
    expect(switchClass({ ...owing, gold: owing.gold + 20 }, poor, rich)).toEqual({ gold: 21, startingGoldOwed: 0 });
    expect(owing.startingGoldOwed).toBe(diff - 1);
  });

  it("stays within the rules' coin cap", () => {
    setSystem({ ...activeSystem, rules: { ...activeSystem.rules, gold: { max: startGold(rich) + 1 } } });
    expect(goldForNewChoice({ race, class: poor, gold: startGold(rich), startingGoldOwed: 0 }, { race, class: rich })?.gold).toBe(startGold(rich) + 1);
  });

  it("a first class brings its starting gold and a cleared class takes it back, so clearing and picking again never gains", () => {
    const first = goldForNewChoice({ race, class: null, gold: 5, startingGoldOwed: 0 }, { race, class: rich });
    expect(first).toEqual({ gold: 5 + startGold(rich), startingGoldOwed: 0 });
    const cleared = goldForNewChoice({ race, class: rich, gold: 1, startingGoldOwed: 0 }, { race, class: null });
    expect(cleared).toEqual({ gold: 0, startingGoldOwed: startGold(rich) - 1 });
    if (!cleared) throw new Error("expected a purse");
    expect(goldForNewChoice({ race, class: null, ...cleared }, { race, class: rich })).toEqual({ gold: 1, startingGoldOwed: 0 });
  });

  it("changes nothing when the choice stays", () => {
    expect(goldForNewChoice({ race, class: rich, gold: 5, startingGoldOwed: 3 }, { race, class: rich })).toBeNull();
  });

});
