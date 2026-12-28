import { describe, expect, it } from "vitest";
import { chosenAbilities, creationLockRefusal, pointsOverBudget, type CreationRules, type LockCandidate } from "./creation-budget";

// The creation check at the owner's lock, and the DM's over-budget mark. The
// numbers are given here as rules, the way the route reads them from the data.

const RULES: CreationRules = {
  freePointsTotal: 7,
  maxPointsPerField: 3,
  spellSlots: 2,
  statLabel: (map, name) => ({ en: `${map}:${name}`, sv: `sv-${name}` }),
};

const candidate = (over: Partial<LockCandidate> = {}): LockCandidate => ({
  attributes: {},
  skills: {},
  spells: [],
  xpSpent: 0,
  inCampaign: false,
  ...over,
});

describe("creationLockRefusal", () => {
  it("lets the points step through at the budget and the cap", () => {
    expect(creationLockRefusal("attributes", candidate({ attributes: { A: 3, B: 2 }, skills: { S: 2 } }), RULES)).toBeNull();
  });

  it("refuses points over the budget, attributes and skills together", () => {
    const refusal = creationLockRefusal("attributes", candidate({ attributes: { A: 3, B: 3 }, skills: { S: 2 } }), RULES);
    expect(refusal).toEqual({ code: "creationOverBudget", params: { used: 8, budget: 7 } });
  });

  it("refuses a field over the cap and names it in both languages", () => {
    const refusal = creationLockRefusal("attributes", candidate({ skills: { S: 4 } }), RULES);
    expect(refusal).toEqual({ code: "creationOverCap", params: { field: "skills:S", fieldSv: "sv-S", value: 4, cap: 3 } });
  });

  it("says the DM can lock when the character is in a campaign", () => {
    expect(creationLockRefusal("attributes", candidate({ attributes: { A: 4 }, inCampaign: true }), RULES)?.code).toBe("creationOverCapDm");
    expect(creationLockRefusal("attributes", candidate({ attributes: { A: 3, B: 3, C: 3 }, inCampaign: true }), RULES)?.code).toBe("creationOverBudgetDm");
  });

  it("does not check points once XP is spent: bought points go past the creation limits", () => {
    expect(creationLockRefusal("attributes", candidate({ attributes: { A: 6, B: 6 }, xpSpent: 10 }), RULES)).toBeNull();
  });

  it("refuses more abilities than the class has slots, also with XP spent", () => {
    const spells = [
      { name: "One", selected: true },
      { name: "Two", selected: true },
      { name: "Three", selected: true },
    ];
    expect(creationLockRefusal("abilities", candidate({ spells, xpSpent: 50 }), RULES)).toEqual({
      code: "creationTooManyAbilities",
      params: { count: 3, slots: 2 },
    });
    expect(creationLockRefusal("abilities", candidate({ spells, inCampaign: true }), RULES)?.code).toBe("creationTooManyAbilitiesDm");
  });

  it("does not check slots for a class the data no longer has", () => {
    const spells = [{ name: "One", selected: true }, { name: "Two", selected: true }, { name: "Three", selected: true }];
    expect(creationLockRefusal("abilities", candidate({ spells }), { ...RULES, spellSlots: undefined })).toBeNull();
  });

  it("checks only the step that closes", () => {
    const c = candidate({ attributes: { A: 9 }, spells: [{ name: "One", selected: true }, { name: "Two", selected: true }, { name: "Three", selected: true }] });
    expect(creationLockRefusal("raceClass", c, RULES)).toBeNull();
    expect(creationLockRefusal("abilities", c, RULES)?.code).toBe("creationTooManyAbilities");
    expect(creationLockRefusal("attributes", c, RULES)?.code).toBe("creationOverCap");
  });
});

describe("chosenAbilities", () => {
  it("counts each chosen name once and skips unchosen and nameless ones", () => {
    expect(
      chosenAbilities([
        { name: "One", selected: true },
        { name: "One", selected: true },
        { name: "Two", selected: false },
        { name: "", selected: true },
      ]),
    ).toBe(1);
  });
});

describe("pointsOverBudget", () => {
  const rules = { freePointsTotal: 7, xpPerPoint: 10 };

  it("counts points bought with XP as real", () => {
    expect(pointsOverBudget({ A: 6, B: 6 }, { S: 3 }, 80, rules)).toBeNull();
  });

  it("marks points given without XP", () => {
    expect(pointsOverBudget({ A: 6, B: 6 }, { S: 3 }, 50, rules)).toEqual({ points: 15, budget: 12, bought: 5 });
    expect(pointsOverBudget({ A: 3, B: 3 }, { S: 2 }, 0, rules)).toEqual({ points: 8, budget: 7, bought: 0 });
  });

  it("does not mark a character within the free points", () => {
    expect(pointsOverBudget({ A: 3 }, { S: 4 }, 0, rules)).toBeNull();
  });
});
