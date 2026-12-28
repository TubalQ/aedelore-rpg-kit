import { describe, expect, it } from "vitest";
import { revertedHp } from "./transforms";

describe("revertedHp", () => {
  it("restores the HP and max HP saved at the transform, HP stopped at the restored max", () => {
    expect(revertedHp({ hp: 10, maxHp: 16 }, { hp: 30, maxHp: 30 })).toEqual({ hp: 10, maxHp: 16 });
    expect(revertedHp({ hp: 25, maxHp: 16 }, { hp: 30, maxHp: 30 })).toEqual({ hp: 16, maxHp: 16 });
  });

  it("keeps HP as saved without a max, and the current values when none were saved", () => {
    expect(revertedHp({ hp: 25, maxHp: 0 }, { hp: 30, maxHp: 30 })).toEqual({ hp: 25, maxHp: 0 });
    expect(revertedHp({}, { hp: 7, maxHp: 12 })).toEqual({ hp: 7, maxHp: 12 });
  });
});
