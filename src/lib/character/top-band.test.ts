import { describe, expect, it } from "vitest";
import {
  counterColor,
  foodDieLabel,
  foodOptions,
  hpFill,
  ladderStartsOpen,
  lockedStepCount,
  stepWorthiness,
  worthinessColor,
  worthinessDescKey,
  worthinessText,
} from "./top-band";

describe("colors", () => {
  it("fills HP by how much is left", () => {
    expect(hpFill(60)).toBe("var(--cs-hp)");
    expect(hpFill(30)).toBe("var(--cs-warn)");
    expect(hpFill(29)).toBe("var(--cs-danger)");
  });

  it("colors a counter by how high it is", () => {
    expect(counterColor(2)).toBe("var(--cs-ok)");
    expect(counterColor(4)).toBe("var(--cs-warn)");
    expect(counterColor(5)).toBe("var(--cs-danger)");
  });

  it("colors worthiness from good to bad", () => {
    expect(worthinessColor(7)).toBe("var(--cs-ok)");
    expect(worthinessColor(3)).toBe("var(--cs-warn)");
    expect(worthinessColor(0)).toBe("var(--color-text-muted)");
    expect(worthinessColor(-5)).toBe("var(--cs-caution)");
    expect(worthinessColor(-6)).toBe("var(--cs-danger)");
  });
});

describe("worthiness", () => {
  it("describes each band of the scale", () => {
    expect(worthinessDescKey(10)).toBe("overview.worthiness.10");
    expect(worthinessDescKey(9)).toBe("overview.worthiness.9");
    expect(worthinessDescKey(6)).toBe("overview.worthiness.5");
    expect(worthinessDescKey(1)).toBe("overview.worthiness.1");
    expect(worthinessDescKey(0)).toBe("overview.worthiness.0");
    expect(worthinessDescKey(-1)).toBe("overview.worthiness.-2");
    expect(worthinessDescKey(-7)).toBe("overview.worthiness.-8");
    expect(worthinessDescKey(-9)).toBe("overview.worthiness.-10");
  });

  it("steps one at a time within the rules' range", () => {
    const range = { min: -10, max: 10 };
    expect(stepWorthiness(0, 1, range)).toBe(1);
    expect(stepWorthiness(0, -1, range)).toBe(-1);
    expect(stepWorthiness(10, 1, range)).toBe(10);
    expect(stepWorthiness(-10, -1, range)).toBe(-10);
    expect(stepWorthiness(4, 1, { min: 0, max: 4 })).toBe(4);
  });

  it("writes a plus on a positive value only", () => {
    expect(worthinessText(3)).toBe("+3");
    expect(worthinessText(0)).toBe(0);
    expect(worthinessText(-2)).toBe(-2);
  });
});

describe("progression drawer", () => {
  it("counts the locked steps", () => {
    expect(lockedStepCount([true, false, true])).toBe(2);
  });

  it("starts open with unspent XP or a step still to lock, closed otherwise", () => {
    expect(ladderStartsOpen(10, 0, [true, true, true])).toBe(true);
    expect(ladderStartsOpen(10, 10, [true, false, true])).toBe(true);
    expect(ladderStartsOpen(10, 10, [true, true, true])).toBe(false);
  });
});

describe("food", () => {
  it("shows a die for a value and nothing for 0 (not set)", () => {
    expect(foodDieLabel(6)).toBe("D6");
    expect(foodDieLabel(10)).toBe("D10");
    expect(foodDieLabel(0)).toBeNull();
  });

  it("offers the rules' values, and keeps a stored value outside them visible", () => {
    expect(foodOptions([0, 6, 10], 6)).toEqual([0, 6, 10]);
    expect(foodOptions([0, 6, 10], 8)).toEqual([0, 6, 8, 10]);
  });
});
