import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getSystem, setSystem } from "@/systems/runtime";
import { CharacterDataSchema, DmEquipmentSchema } from "@/lib/schemas/character";
import { SessionEquipmentSchema } from "@/lib/schemas/session";
import { StashEquipmentSchema } from "@/lib/schemas/stash";
import { KIND_SCHEMAS, crossRefErrors } from "@/lib/schemas/system-data";
import {
  ATTRIBUTE_NAMES,
  BONUS_NAME_TO_FIELD_ID,
  attributeAbbr,
  getSkillAttribute,
  isKnownAbility,
  parseBonuses,
} from "./attributes";
import { aggregateDisadvantages, penaltySkill, penaltySkills } from "./armor";
import { computeBonusSources, computeWeaponAtk } from "./bonus-calc";
import { formAttributeValues, getTransformsForClass } from "./transforms";
import { normalizeStatName, tAttr, tBonus, tSkill } from "@/lib/i18n/game-terms";
import { RENAMED, withRenamedAttribute, type RenamedSystem } from "./test-fixtures/renamed-attribute";

// No attribute or skill name is written in the code any more, so a
// rename is a data migration only. These run the engine on the active system
// with one attribute and one of its skills renamed in the game data (the
// fixture), and expect the new names to work everywhere the old ones did.

const original = getSystem();
let r: RenamedSystem;

beforeEach(() => {
  r = withRenamedAttribute(original);
  setSystem(r.system);
});
afterEach(() => setSystem(original));

const character = (extra: Record<string, unknown> = {}) => CharacterDataSchema.parse(extra);

describe("an attribute renamed in the game data", () => {
  it("is still valid game data", () => {
    const parsed = KIND_SCHEMAS.attributes.safeParse(r.system.attributes);
    expect(parsed.success ? [] : parsed.error.issues).toEqual([]);
    expect(crossRefErrors("attributes", r.system.attributes, { attributeNames: [...ATTRIBUTE_NAMES], skillNames: [], weaponNames: [], classNames: [], shieldNames: [], armorNames: [], bodyParts: [] }).errors).toEqual([]);
  });

  it("is listed under its new name and the old one is gone", () => {
    expect(ATTRIBUTE_NAMES).toContain(RENAMED.attribute);
    expect(ATTRIBUTE_NAMES).not.toContain(r.from.attribute);
    expect(getSkillAttribute(RENAMED.skill)).toBe(RENAMED.attribute);
  });

  it("reads its labels and short form from the data", () => {
    expect(tAttr(RENAMED.attribute, "sv")).toBe(RENAMED.attributeSv);
    expect(tAttr(RENAMED.attribute, "en")).toBe(RENAMED.attribute);
    expect(tSkill(RENAMED.skill, "sv")).toBe(RENAMED.skillSv);
    expect(attributeAbbr(RENAMED.attribute)).toBe(RENAMED.attributeAbbr);
    // The old name has no label left in the code either.
    expect(tAttr(r.from.attribute, "sv")).toBe(r.from.attribute);
  });

  it("matches free-text stats against the new names and labels only", () => {
    expect(normalizeStatName(RENAMED.attribute.toLowerCase())).toBe(RENAMED.attribute);
    expect(normalizeStatName(RENAMED.attributeSv.toUpperCase())).toBe(RENAMED.attribute);
    expect(normalizeStatName(RENAMED.skillSv)).toBe(RENAMED.skill);
    expect(normalizeStatName(r.from.attribute)).toBeNull();
    expect(tBonus(`+1 ${RENAMED.attribute}`, "sv")).toBe(`+1 ${RENAMED.attributeSv}`);
  });

  it("counts race and class bonuses written with the new name", () => {
    expect(parseBonuses([`+2 ${RENAMED.attribute}`, `-1 ${RENAMED.skill}`, `+1 ${r.from.attribute}`])).toEqual({
      attributes: { [RENAMED.attribute]: 2 },
      skills: { [RENAMED.skill]: -1 },
    });
  });

  it("counts gear bonuses on the new name, also when written with its Swedish label", () => {
    const data = character({
      dmEquipment: [{ name: "Belt", type: "misc", bonuses: [{ stat: RENAMED.attributeSv.toLowerCase(), value: 2 }] }],
      wornItems: [{ name: "Belt" }],
    });
    expect(computeBonusSources(RENAMED.attribute, 1, data).equipment).toBe(2);
  });

  it("gives a weapon whose ability is the new name its modifier", () => {
    const data = character({ attributes: { [RENAMED.attribute]: 4 } });
    expect(isKnownAbility(RENAMED.attribute)).toBe(true);
    expect(isKnownAbility(r.from.attribute)).toBe(false);
    // getModifier(4) = 2
    expect(computeWeaponAtk({ ability: RENAMED.attribute, bonus: "+1" }, data)).toBe(3);
  });

  it("reads a transform form through the new field ids", () => {
    expect(BONUS_NAME_TO_FIELD_ID[RENAMED.attribute]).toMatch(/^brawn_value$/);
    expect(Object.keys(BONUS_NAME_TO_FIELD_ID)).not.toContain("Agility");
    const form = getTransformsForClass(r.shiftClass)!.forms.beast;
    expect(formAttributeValues(form)).toEqual([{ name: RENAMED.attribute, value: 6 }]);
    const data = character({ class: r.shiftClass, transformState: { active: "beast", charges: 0, maxCharges: 1 } });
    expect(computeBonusSources(RENAMED.attribute, 0, data).total).toBe(6);
    expect(computeBonusSources(RENAMED.skill, 0, data).total).toBe(4);
  });

  it("keeps the renamed skill's armor disadvantage token", () => {
    const token = original.attributes.skills[r.from.skill].abbr ?? r.from.skill;
    expect(penaltySkills()).toContainEqual({ token, skill: RENAMED.skill });
    expect(penaltySkill(token)).toBe(RENAMED.skill);
    expect(penaltySkill(RENAMED.skill)).toBe(RENAMED.skill);
    expect(aggregateDisadvantages([{ hp: 1, disadvantage: `-1 ${token}` }], null)).toEqual({ [token]: -1 });
  });
});

describe("short forms in the game data", () => {
  it("fall back to the first three letters, and to the name for a skill", () => {
    const a = original.attributes;
    const name = a.attributeNames[0];
    const skill = a.skillNames[0];
    setSystem({
      ...original,
      attributes: {
        ...a,
        attributes: { ...a.attributes, [name]: { ...a.attributes[name], abbr: undefined } },
        skills: { ...a.skills, [skill]: { ...a.skills[skill], abbr: "  " } },
      },
    });
    expect(attributeAbbr(name)).toBe(name.slice(0, 3));
    expect(penaltySkills()[0]).toEqual({ token: skill, skill });
  });

  it("two skills cannot share one", () => {
    const a = original.attributes;
    const [s1, s2] = a.skillNames;
    const data = { ...a, skills: { ...a.skills, [s1]: { ...a.skills[s1], abbr: "X" }, [s2]: { ...a.skills[s2], abbr: "X" } } };
    const refs = { attributeNames: [...a.attributeNames], skillNames: [...a.skillNames], weaponNames: [], classNames: [], shieldNames: [], armorNames: [], bodyParts: [] };
    expect(crossRefErrors("attributes", data, refs).errors).toEqual([`skill "${s2}": short form "X" is already the short form of "${s1}".`]);
    const clash = { ...a, skills: { ...a.skills, [s2]: { ...a.skills[s2], abbr: s1 } } };
    expect(crossRefErrors("attributes", clash, refs).errors).toEqual([`skill "${s2}": short form "${s1}" is already a skill name.`]);
  });
});

describe("where a rename has names to rewrite", () => {
  // Three places store equipment, characters.data (dmEquipment),
  // campaign_items.data (kind equipment) and game_sessions.data.equipment[]:
  // all three store equipment whose fields carry attribute and skill names.
  it("the equipment of a character, the stash and a session carries the same name fields", () => {
    const nameFields = ["bonuses", "ability", "advantage", "disadvantage"];
    for (const schema of [DmEquipmentSchema, StashEquipmentSchema, SessionEquipmentSchema]) {
      expect(Object.keys(schema.shape)).toEqual(expect.arrayContaining(nameFields));
    }
  });
});
