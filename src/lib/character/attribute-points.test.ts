import { describe, expect, it } from "vitest";
import {
  NO_DELTAS,
  bumpDelta,
  creationPointsUsed,
  creationStep,
  deltaPoints,
  equipmentIcon,
  fmtSigned,
  stepDisabled,
  type StepState,
} from "./attribute-points";

describe("fmtSigned and equipmentIcon", () => {
  it("writes a sign on a positive value only", () => {
    expect(fmtSigned(2)).toBe("+2");
    expect(fmtSigned(-2)).toBe("-2");
    expect(fmtSigned(0)).toBe("0");
  });

  it("marks weapons, worn misc items and the rest", () => {
    expect(equipmentIcon("weapon")).toBe("⚔");
    expect(equipmentIcon("misc")).toBe("💍");
    expect(equipmentIcon("armor")).toBe("🛡");
    expect(equipmentIcon("shield")).toBe("🛡");
  });
});

describe("points", () => {
  it("counts attributes and skills together", () => {
    expect(creationPointsUsed({ A: 2, B: 1 }, { s: 3 })).toBe(6);
    expect(deltaPoints({ attributes: { A: 1 }, skills: { s: 2, t: 0 } })).toBe(3);
    expect(deltaPoints(NO_DELTAS)).toBe(0);
  });
});

describe("creationStep", () => {
  it("raises within the cap and the points left", () => {
    expect(creationStep(1, 2, 3, 1)).toBe(2);
    expect(creationStep(1, 2, 3, 0)).toBeNull();
    expect(creationStep(3, 4, 3, 5)).toBeNull();
  });

  it("lowers from where the stat is, also above the cap, and not below 0", () => {
    expect(creationStep(5, 4, 3, 0)).toBe(4);
    expect(creationStep(0, -1, 3, 0)).toBe(0);
  });
});

describe("bumpDelta", () => {
  it("adds and takes away a point on the named stat", () => {
    const one = bumpDelta(NO_DELTAS, "skills", "s", 1, 0, 2);
    expect(one).toEqual({ attributes: {}, skills: { s: 1 } });
    expect(bumpDelta(one, "skills", "s", -1, 1, 2)).toEqual({ attributes: {}, skills: { s: 0 } });
  });

  it("stops at what the XP buys and at 0", () => {
    const prev = { attributes: { A: 2 }, skills: {} };
    expect(bumpDelta(prev, "attributes", "A", 1, 2, 2)).toBe(prev);
    expect(bumpDelta(NO_DELTAS, "attributes", "A", -1, 0, 2)).toEqual({ attributes: { A: 0 }, skills: {} });
  });
});

describe("stepDisabled", () => {
  const base: StepState = {
    dm: false, dmPending: false, spendMode: false, locked: false,
    value: 1, delta: 0, cap: 3, xpCap: 10, pointsLeft: 2, pointsAdded: 0, xpPointsAvailable: 0,
  };

  it("building: off when locked, at 0, at the cap or with no points left", () => {
    expect(stepDisabled(base)).toEqual({ minus: false, plus: false });
    expect(stepDisabled({ ...base, locked: true })).toEqual({ minus: true, plus: true });
    expect(stepDisabled({ ...base, value: 0 }).minus).toBe(true);
    expect(stepDisabled({ ...base, value: 3 }).plus).toBe(true);
    expect(stepDisabled({ ...base, pointsLeft: 0 }).plus).toBe(true);
  });

  it("spend mode: minus only takes back added points, plus stops at what the XP buys", () => {
    const spend = { ...base, locked: true, spendMode: true, value: 5, xpPointsAvailable: 2 };
    expect(stepDisabled(spend)).toEqual({ minus: true, plus: false });
    expect(stepDisabled({ ...spend, delta: 1, pointsAdded: 2 })).toEqual({ minus: false, plus: true });
  });

  it("spend mode: plus stops at the rules' cap for XP with XP left", () => {
    const spend = { ...base, locked: true, spendMode: true, xpPointsAvailable: 5 };
    expect(stepDisabled({ ...spend, value: 9 }).plus).toBe(false);
    expect(stepDisabled({ ...spend, value: 10 }).plus).toBe(true);
    expect(stepDisabled({ ...spend, value: 12 }).plus).toBe(true);
  });

  it("DM: no cap and no budget, off while a change is on its way", () => {
    const dm = { ...base, dm: true, locked: true, value: 12, pointsLeft: 0 };
    expect(stepDisabled(dm)).toEqual({ minus: false, plus: false });
    expect(stepDisabled({ ...dm, value: 0 }).minus).toBe(true);
    expect(stepDisabled({ ...dm, dmPending: true })).toEqual({ minus: true, plus: true });
  });
});
