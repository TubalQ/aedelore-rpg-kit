import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getSystem, setSystem } from "@/systems/runtime";
import type { ActiveSystem, TransformForm, VoidStageData } from "@/systems/types";
import { CharacterDataSchema } from "@/lib/schemas/character";
import { ATTRIBUTE_NAMES, attributeFieldId, getSkillsForAttribute } from "./attributes";
import { computeBonusSources, countedVoidBonuses, getAttributeTotal } from "./bonus-calc";
import { voidBonusesAt } from "./void-corruption";

// The stat bonuses of the Void corruption stages count into the stats on
// their own, cumulatively: at step n the character has the bonuses of stages
// 1 to n. Run on the active system with test stages that name its own
// attributes and a skill, so no attribute name is written here.

const original = getSystem();
const [A, B] = ATTRIBUTE_NAMES;
const S = getSkillsForAttribute(B)[0];
const SHIFT_CLASS = original.classes.names[0];

const stage = (name: string, bonuses: string[] | undefined, gmTakesOver = false): VoidStageData => ({
  name,
  description: "",
  boon: "",
  abilityName: "",
  ability: "",
  price: "",
  bonuses,
  gmTakesOver,
});
const STAGES = [stage("One", [`+2 ${S}`]), stage("Two", [`+2 ${A}`]), stage("Three", [`+2 ${B}`, "+1 Nothing at all"]), stage("Four", [], true)];

const form: TransformForm = {
  name: "Beast",
  icon: "*",
  type: "replace",
  attributes: { [attributeFieldId(A)]: 6 },
  skills: {},
  hp: 20,
  block: 0,
  attack: { name: "Claws", atk: "+1", damage: "1d8", range: "Melee" },
};

beforeEach(() => {
  const system: ActiveSystem = {
    ...original,
    voidCorruption: { stages: STAGES },
    transforms: { ...original.transforms, [SHIFT_CLASS]: { name: "Shift", triggerSpell: "", maxCharges: 1, resetOn: "rest", disableArcana: false, forms: { beast: form } } },
  };
  setSystem(system);
});
afterEach(() => setSystem(original));

const at = (voidCorruption: number, extra: Record<string, unknown> = {}) => CharacterDataSchema.parse({ voidCorruption, ...extra });
const voidOf = (name: string, level: number): number => computeBonusSources(name, 0, at(level)).void;

describe("Void corruption stage bonuses", () => {
  it("give nothing at step 0", () => {
    expect(voidBonusesAt(0)).toEqual([]);
    for (const name of [A, B, S]) expect(voidOf(name, 0)).toBe(0);
  });

  it("give the first stage's bonus at step 1", () => {
    expect(voidBonusesAt(1)).toEqual([`+2 ${S}`]);
    expect(voidOf(S, 1)).toBe(2);
    expect(voidOf(A, 1)).toBe(0);
  });

  it("add up: at step 3 the character has the bonuses of stages 1 to 3", () => {
    expect([voidOf(S, 3), voidOf(A, 3), voidOf(B, 3)]).toEqual([2, 2, 2]);
    // A bonus naming no stat of the system counts for nothing, as for races.
    expect(computeBonusSources(B, 1, at(3)).total).toBe(3);
  });

  it("keep the earlier bonuses at the last stage, which adds none", () => {
    expect([voidOf(S, 4), voidOf(A, 4), voidOf(B, 4)]).toEqual([2, 2, 2]);
  });

  it("read a stored step above the stages as the last stage, and a stage without a list as none", () => {
    expect(voidOf(A, 9)).toBe(2);
    setSystem({ ...getSystem(), voidCorruption: { stages: [stage("Plain", undefined)] } });
    expect(voidOf(A, 1)).toBe(0);
  });

  it("count into the total every view and the weapon ATK read", () => {
    const data = at(2, { attributes: { [A]: 1 } });
    expect(getAttributeTotal(A, data)).toBe(3);
  });

  it("give way to an active wildshape form for a stat the form sets, and keep counting for the others", () => {
    const shifted = at(3, { class: SHIFT_CLASS, transformState: { active: "beast", charges: 0, maxCharges: 1 } });
    const formStat = computeBonusSources(A, 0, shifted);
    expect(formStat).toMatchObject({ void: 0, total: 6 });
    expect(computeBonusSources(B, 0, shifted).void).toBe(2);
    expect(computeBonusSources(S, 0, shifted).void).toBe(2);
  });

  it("list the bonuses the stats count now the same way, setting aside those an active form overrides", () => {
    expect(countedVoidBonuses(at(3))).toEqual({ counted: [`+2 ${S}`, `+2 ${A}`, `+2 ${B}`], overridden: [] });
    const shifted = at(3, { class: SHIFT_CLASS, transformState: { active: "beast", charges: 0, maxCharges: 1 } });
    expect(countedVoidBonuses(shifted)).toEqual({ counted: [`+2 ${S}`, `+2 ${B}`], overridden: [`+2 ${A}`] });
    expect(countedVoidBonuses(at(0))).toEqual({ counted: [], overridden: [] });
  });
});
