import { describe, expect, it } from "vitest";
import { CharacterDataSchema, StealStateSchema } from "@/lib/schemas/character";
import type { StealRules } from "@/systems/types";
import {
  bagExpired,
  bagMinutesLeft,
  bagMsLeft,
  bagOpenMinutes,
  canSteal,
  DEFAULT_BAG_OPEN_MINUTES,
  resolveSteal,
  stealBonus,
  stealDc,
  stealSkill,
  stealSpentAt,
  stealStateAt,
} from "./steal";
import { getAttributeTotal } from "./bonus-calc";

// The steal roll as the owner decided it, with the totals on the sheet.

const steal: StealRules = {
  skill: "Sleight of Hand",
  against: "Perception",
  minSkill: 1,
  dcBase: 10,
  dcMin: 13,
  bonusAttribute: "Dexterity",
  bonusDivisor: 2,
  bonusClasses: ["Rogue"],
};
const sheet = (data: Record<string, unknown>) => CharacterDataSchema.parse(data);

describe("the steal roll", () => {
  it("is against 10 + the target's Perception, never below 13 (Perception 4 gives DC 14)", () => {
    expect(stealDc(sheet({ skills: { Perception: 4 } }), steal)).toBe(14);
    expect(stealDc(sheet({ skills: { Perception: 1 } }), steal)).toBe(13);
    expect(stealDc(sheet({}), steal)).toBe(13);
  });

  it("meets the DC to succeed; a natural 20 always succeeds and a natural 1 always fails", () => {
    expect(resolveSteal(10, 3, 0, 13)).toEqual({ natural: 10, skill: 3, bonus: 0, total: 13, success: true });
    expect(resolveSteal(9, 3, 0, 13).success).toBe(false);
    expect(resolveSteal(20, 0, 0, 40).success).toBe(true);
    expect(resolveSteal(1, 30, 5, 13).success).toBe(false);
  });

  it("adds Dexterity divided by 2, rounded down, for a Rogue only", () => {
    const thief = sheet({ class: "Rogue", attributes: { Dexterity: 3 }, skills: { "Sleight of Hand": 2 } });
    expect(stealBonus(thief, steal)).toBe(Math.floor(getAttributeTotal("Dexterity", thief) / 2));
    expect(stealBonus(thief, steal)).toBeGreaterThan(0);
    const other = sheet({ attributes: { Dexterity: 5 }, skills: { "Sleight of Hand": 2 } });
    expect(stealBonus(other, steal)).toBe(0);
    expect(stealBonus(thief, { ...steal, bonusAttribute: "" })).toBe(0);
  });

  it("needs at least 1 in the skill, whatever the block says", () => {
    expect(canSteal(sheet({ skills: { "Sleight of Hand": 1 } }), steal)).toBe(true);
    expect(canSteal(sheet({}), steal)).toBe(false);
    expect(canSteal(sheet({}), { ...steal, minSkill: 0 })).toBe(false);
    expect(canSteal(sheet({ skills: { "Sleight of Hand": 2 } }), { ...steal, minSkill: 3 })).toBe(false);
    expect(stealSkill(sheet({ skills: { "Sleight of Hand": 2 } }), steal)).toBe(2);
  });
});

describe("the bag's time limit", () => {
  const OPENED = "2026-12-12T12:00:00.000Z";
  const at = (iso: string): number => Date.parse(iso);
  const open = { targetId: 2, opened: true, done: false, openedAt: OPENED };

  it("reads the rules' minutes, and 5 for a block without them", () => {
    expect(DEFAULT_BAG_OPEN_MINUTES).toBe(5);
    expect(bagOpenMinutes(steal)).toBe(5);
    expect(bagOpenMinutes({ ...steal, bagOpenMinutes: 12 })).toBe(12);
    // A game that lost its steal rules still ends a bag in time.
    expect(bagOpenMinutes(null)).toBe(5);
    expect(bagOpenMinutes(undefined)).toBe(5);
  });

  it("counts down from the open, and is over at the limit", () => {
    expect(bagMsLeft(OPENED, 5, at(OPENED))).toBe(5 * 60_000);
    expect(bagMsLeft(OPENED, 5, at("2026-12-12T12:04:59.000Z"))).toBe(1000);
    expect(bagMsLeft(OPENED, 5, at("2026-12-12T12:05:00.000Z"))).toBe(0);
    expect(bagMsLeft(OPENED, 5, at("2026-12-12T13:00:00.000Z"))).toBe(0);
    expect(bagMsLeft("2026-12-12T13:00:00.000+01:00", 5, at("2026-12-12T12:04:00.000Z"))).toBe(60_000);
  });

  it("an open time ahead of the clock never stretches the limit, and none or a broken one is over", () => {
    expect(bagMsLeft("2026-12-12T13:00:00.000Z", 5, at(OPENED))).toBe(5 * 60_000);
    expect(bagMsLeft(undefined, 5, at(OPENED))).toBe(0);
    expect(bagMsLeft("not a time", 5, at(OPENED))).toBe(0);
  });

  it("an open bag past its time is a spent try; a closed, spent or missing state is as it was", () => {
    const later = at("2026-12-12T12:06:00.000Z");
    expect(bagExpired(open, 5, at("2026-12-12T12:01:00.000Z"))).toBe(false);
    expect(bagExpired(open, 5, later)).toBe(true);
    expect(stealStateAt(open, 5, later)).toEqual({ ...open, done: true });
    expect(stealStateAt(open, 10, later)).toEqual(open);
    const { openedAt: _openedAt, ...old } = open;
    expect(bagExpired(old, 5, at(OPENED))).toBe(true);
    for (const s of [null, { ...open, done: true }, { targetId: 2, opened: false, done: true }]) {
      expect(bagExpired(s, 5, later)).toBe(false);
      expect(stealStateAt(s, 5, later)).toEqual(s);
    }
  });

  it("the stored state keeps a time and reads an old or broken one as none", () => {
    expect(StealStateSchema.parse(open)).toEqual(open);
    expect(StealStateSchema.parse({ targetId: 2, opened: true, done: false })).toEqual({ targetId: 2, opened: true, done: false });
    expect(StealStateSchema.parse({ ...open, openedAt: "yesterday" })).toEqual({ targetId: 2, opened: true, done: false });
    expect(StealStateSchema.parse({ ...open, openedAt: 5 })).toEqual({ targetId: 2, opened: true, done: false });
  });

  it("a try counts as spent when written so or when its bag's time ran out, and not while the bag has time left", () => {
    const later = at("2026-12-12T12:06:00.000Z");
    expect(stealSpentAt(open, 5, at("2026-12-12T12:01:00.000Z"))).toBe(false);
    expect(stealSpentAt(open, 5, later)).toBe(true);
    const { openedAt: _openedAt, ...old } = open;
    expect(stealSpentAt(old, 5, at(OPENED))).toBe(true);
    expect(stealSpentAt({ targetId: 2, opened: false, done: true }, 5, at(OPENED))).toBe(true);
    expect(stealSpentAt(null, 5, later)).toBe(false);
  });

  it("names the minutes left only when clearly less than the whole time, rounded up, and 1 for less than a minute", () => {
    expect(bagMinutesLeft(5 * 60_000, 5)).toBeNull();
    expect(bagMinutesLeft(5 * 60_000 - 30_000, 5)).toBeNull();
    expect(bagMinutesLeft(5 * 60_000 - 30_001, 5)).toBe(5);
    expect(bagMinutesLeft(150_000, 5)).toBe(3);
    expect(bagMinutesLeft(60_000, 5)).toBe(1);
    expect(bagMinutesLeft(30_000, 5)).toBe(1);
    expect(bagMinutesLeft(0, 5)).toBeNull();
    // A one-minute bag a few seconds after it opened says nothing.
    expect(bagMinutesLeft(55_000, 1)).toBeNull();
    expect(bagMinutesLeft(20_000, 1)).toBe(1);
  });
});
