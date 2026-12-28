import { describe, expect, it } from "vitest";
import { SYSTEMS } from "@/systems";
import { bonusSaveProblems, classes, races, religions } from "./system-data";

// Race, class and religion bonuses: either stored form passes the schema, and
// the save check refuses, line by line, a bonus that would count for nothing.

const refs = { attributeNames: ["Strength", "Wisdom"], skillNames: ["Stealth"] };
const equipment = { weapon: "", food: "", gold: 0, worthiness: 0, hp: 10 };
const race = (bonuses: unknown) => ({ names: ["Elf"], data: { Elf: { name: "Elf", bonuses, startingEquipment: equipment } } });

describe("the bonus schema", () => {
  it("takes text lines and the structured form", () => {
    expect(races.safeParse(race(["+1 Strength", "Darkvision"])).success).toBe(true);
    expect(races.safeParse(race({ bonuses: [{ stat: "Strength", value: -1 }], notes: ["Darkvision"] })).success).toBe(true);
    expect(religions.safeParse({ names: ["None"], data: { None: { name: "None", deity: "", description: "", bonuses: { bonuses: [], notes: [] } } } }).success).toBe(true);
  });

  it("refuses a bonus with a fraction, no stat, or no notes list", () => {
    expect(races.safeParse(race({ bonuses: [{ stat: "Strength", value: 1.5 }], notes: [] })).success).toBe(false);
    expect(races.safeParse(race({ bonuses: [{ stat: " ", value: 1 }], notes: [] })).success).toBe(false);
    expect(races.safeParse(race({ bonuses: [] })).success).toBe(false);
  });

  it.each(Object.keys(SYSTEMS))("takes the races, classes and religions of the %s seed", (id) => {
    const s = SYSTEMS[id];
    expect(races.safeParse(s.races).success).toBe(true);
    expect(classes.safeParse(s.classes).success).toBe(true);
    expect(religions.safeParse(s.religions).success).toBe(true);
  });
});

describe("bonusSaveProblems", () => {
  it("lets known stats and notes through, in either form", () => {
    expect(bonusSaveProblems("races", race(["+1 Strength", "-2 Stealth", "Starting Gold: 10"]), refs)).toEqual([]);
    expect(bonusSaveProblems("races", race({ bonuses: [{ stat: "Wisdom", value: 2 }], notes: ["2 apples"] }), refs)).toEqual([]);
  });

  it("names the line of a bonus to an unknown stat or to none", () => {
    expect(bonusSaveProblems("races", race(["+1 Might"]), refs)).toEqual([{ code: "bonusUnknownStat", params: { name: "Elf", line: "+1 Might" } }]);
    expect(bonusSaveProblems("races", race({ bonuses: [{ stat: "Might", value: 2 }, { stat: "", value: 1 }], notes: [] }), refs)).toEqual([
      { code: "bonusUnknownStat", params: { name: "Elf", line: "+2 Might" } },
      { code: "bonusUnknownStat", params: { name: "Elf", line: "+1" } },
    ]);
  });

  it("refuses a value that is not a whole number", () => {
    expect(bonusSaveProblems("races", race({ bonuses: [{ stat: "Strength", value: 1.5 }], notes: [] }), refs)).toEqual([
      { code: "bonusNotWhole", params: { name: "Elf", line: "+1.5 Strength" } },
    ]);
    expect(bonusSaveProblems("races", race({ bonuses: [{ stat: "Strength", value: "2" }], notes: [] }), refs)).toEqual([
      { code: "bonusNotWhole", params: { name: "Elf", line: "2 Strength" } },
    ]);
  });

  it("refuses a line that starts with a number but has no sign, which would count for nothing", () => {
    expect(bonusSaveProblems("races", race(["2 Strength"]), refs)).toEqual([{ code: "bonusNoSign", params: { name: "Elf", line: "2 Strength" } }]);
  });

  it("lets a religion, and only a religion, change the starting worthiness", () => {
    const religion = { names: ["Veil"], data: { Veil: { name: "Veil", deity: "", description: "", bonuses: ["-5 Worthiness"] } } };
    expect(bonusSaveProblems("religions", religion, refs)).toEqual([]);
    expect(bonusSaveProblems("races", race(["-5 Worthiness"]), refs)).toHaveLength(1);
  });

  it("checks no stat names while the attributes are not known, and no other kind", () => {
    expect(bonusSaveProblems("races", race(["+1 Might"]), { attributeNames: [], skillNames: [] })).toEqual([]);
    expect(bonusSaveProblems("weapons", race(["+1 Might"]), refs)).toEqual([]);
  });

  it.each(Object.keys(SYSTEMS))("finds nothing in the races, classes and religions of the %s seed", (id) => {
    const s = SYSTEMS[id];
    const own = { attributeNames: [...s.attributes.attributeNames], skillNames: [...s.attributes.skillNames] };
    expect(bonusSaveProblems("races", s.races, own)).toEqual([]);
    expect(bonusSaveProblems("classes", s.classes, own)).toEqual([]);
    expect(bonusSaveProblems("religions", s.religions, own)).toEqual([]);
  });
});

describe("the class schema", () => {
  const cls = (arcanaMax: number, arcanaStart: number) => ({
    names: ["Mystic"],
    data: { Mystic: { name: "Mystic", bonuses: [], startingEquipment: {}, abilityType: "arcana", arcanaMax, arcanaStart, spellSlots: 0 } },
  });

  it("refuses an arcana start above the arcana max, and takes one within it or with no max", () => {
    const over = classes.safeParse(cls(16, 20));
    expect(over.success).toBe(false);
    expect(over.error?.issues[0]?.path).toEqual(["data", "Mystic", "arcanaStart"]);
    expect(classes.safeParse(cls(16, 16)).success).toBe(true);
    expect(classes.safeParse(cls(0, 5)).success).toBe(true);
  });
});
