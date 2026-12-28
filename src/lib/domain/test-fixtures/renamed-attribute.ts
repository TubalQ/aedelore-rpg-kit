// Test fixture for renaming an attribute: the active system with one attribute and one of its
// skills renamed the way a data migration would rename them. The code reads every name from the data, so the
// tests run the engine on this system and expect the new names to work and
// the old ones to be gone. No tool renames anything in the app; this lives
// with the tests only.

import { attributeFieldId, skillFieldId } from "@/lib/domain/attributes";
import { isStructuredBonuses } from "@/lib/domain/rule-bonuses";
import type { AttributeData, BonusList, ActiveSystem, SkillData, TransformForm } from "@/systems/types";

export const RENAMED = {
  attribute: "Brawn",
  attributeSv: "Kraft",
  attributeAbbr: "Brn",
  skill: "Climbing",
  skillSv: "Klättring",
} as const;

export interface RenamedSystem {
  system: ActiveSystem;
  /** The names before the rename (they came from the active system's data). */
  from: { attribute: string; skill: string };
  /** The class whose test form the fixture adds (keyed on the old field ids). */
  shiftClass: string;
}

const swap = (list: readonly string[], from: string, to: string): string[] => list.map((n) => (n === from ? to : n));

/** "+1 Strength" reads "+1 Brawn", and so on for the renamed names. */
function renameBonus(line: string, names: Map<string, string>): string {
  const m = line.match(/^([+\-−]\d+\s+)(.+)$/);
  const to = m ? names.get(m[2].trim()) : undefined;
  return m && to ? `${m[1]}${to}` : line;
}

function renameFieldIds(record: Readonly<Record<string, number>>, ids: Map<string, string>): Record<string, number> {
  return Object.fromEntries(Object.entries(record).map(([k, v]) => [ids.get(k) ?? k, v]));
}

export function withRenamedAttribute(base: ActiveSystem): RenamedSystem {
  const a = base.attributes;
  const fromAttr = a.attributeNames.find((n) => a.attributes[n].skills.length > 0);
  if (!fromAttr) throw new Error("the fixture needs an attribute with a skill");
  const fromSkill = a.attributes[fromAttr].skills[0];
  const to = { attribute: RENAMED.attribute, skill: RENAMED.skill };
  const names = new Map([
    [fromAttr, to.attribute],
    [fromSkill, to.skill],
  ]);

  // A transform form on the first class, keyed on the OLD field ids as the
  // stored data has them before the rename.
  const shiftClass = base.classes.names[0];
  const form: TransformForm = {
    name: "Beast",
    icon: "*",
    type: "replace",
    attributes: { [attributeFieldId(fromAttr)]: 6 },
    skills: { [skillFieldId(fromAttr, fromSkill)]: 4 },
    hp: 20,
    block: 0,
    attack: { name: "Claws", atk: "+1", damage: "1d8", range: "Melee" },
  };

  // Every field id under the renamed attribute, and the renamed skill's own.
  const ids = new Map<string, string>([[attributeFieldId(fromAttr), attributeFieldId(to.attribute)]]);
  for (const sk of a.attributes[fromAttr].skills) {
    ids.set(skillFieldId(fromAttr, sk), skillFieldId(to.attribute, names.get(sk) ?? sk));
  }

  const attributes: Record<string, AttributeData> = {};
  for (const [k, v] of Object.entries(a.attributes)) {
    const key = names.get(k) ?? k;
    attributes[key] = {
      ...v,
      ...(k === fromAttr ? { name: to.attribute, labelSv: RENAMED.attributeSv, labelEn: to.attribute, abbr: RENAMED.attributeAbbr } : {}),
      skills: swap(v.skills, fromSkill, to.skill),
    };
  }
  const skills: Record<string, SkillData> = {};
  for (const [k, v] of Object.entries(a.skills)) {
    const key = names.get(k) ?? k;
    // The renamed skill keeps its short form: armor disadvantages that write
    // it ("-1 Ath") go on naming it.
    skills[key] = {
      ...v,
      ...(k === fromSkill ? { name: to.skill, labelSv: RENAMED.skillSv, labelEn: to.skill } : {}),
      attribute: names.get(v.attribute) ?? v.attribute,
    };
  }

  const transforms = Object.fromEntries(
    Object.entries({ ...base.transforms, [shiftClass]: { name: "Shift", triggerSpell: "", maxCharges: 1, resetOn: "rest" as const, disableArcana: false, forms: { beast: form } } }).map(
      ([cls, def]) => [
        cls,
        {
          ...def,
          forms: Object.fromEntries(
            Object.entries(def.forms).map(([k, f]) => [k, { ...f, attributes: renameFieldIds(f.attributes, ids), skills: renameFieldIds(f.skills, ids) }]),
          ),
        },
      ],
    ),
  );

  // Text lines stay lines; the structured form renames the stat of each bonus.
  const renameList = (list: BonusList): BonusList =>
    isStructuredBonuses(list)
      ? { ...list, bonuses: list.bonuses.map((b) => ({ ...b, stat: names.get(b.stat) ?? b.stat })) }
      : list.map((b) => renameBonus(b, names));
  const bonuses = <T extends { bonuses: BonusList }>(r: Readonly<Record<string, T>>): Record<string, T> =>
    Object.fromEntries(Object.entries(r).map(([k, v]) => [k, { ...v, bonuses: renameList(v.bonuses) }]));

  const system: ActiveSystem = {
    ...base,
    attributes: {
      ...a,
      attributeNames: swap(a.attributeNames, fromAttr, to.attribute),
      attributes,
      skillNames: swap(a.skillNames, fromSkill, to.skill),
      skills,
    },
    transforms,
    races: { ...base.races, data: bonuses(base.races.data) },
    classes: { ...base.classes, data: bonuses(base.classes.data) },
    religions: { ...base.religions, data: bonuses(base.religions.data) },
    weapons: {
      ...base.weapons,
      weapons: base.weapons.weapons.map((w) => ({ ...w, ability: w.ability.split("/").map((p) => names.get(p.trim()) ?? p).join("/") })),
    },
  };
  return { system, from: { attribute: fromAttr, skill: fromSkill }, shiftClass };
}
