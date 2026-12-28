import { describe, expect, it } from "vitest";
import { parseDice, rollDice } from "./dice";

describe("dice expressions", () => {
  it("reads count and sides, one die without a count", () => {
    expect(parseDice("1D6")).toEqual({ count: 1, sides: 6 });
    expect(parseDice(" 2d4 ")).toEqual({ count: 2, sides: 4 });
    expect(parseDice("d20")).toEqual({ count: 1, sides: 20 });
  });

  it("refuses anything else", () => {
    for (const s of ["", "6", "1D", "D", "1D6+2", "x1D6", "1.5D6"]) expect(parseDice(s), s).toBeNull();
  });

  it("sums the dice from the given roller", () => {
    const rolls = [3, 5];
    expect(rollDice({ count: 2, sides: 6 }, () => rolls.shift() ?? 0)).toBe(8);
  });
});
