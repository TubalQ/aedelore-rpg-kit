// The attributes kind holds attribute + skill DEFINITIONS (records + parallel
// name arrays) plus rules scalars. Edited as two lists; the stored shape is
// rebuilt on every change (add/edit supported, rename is not - see the plan).

import { keyRows } from "./named-rows";

export type AttrDef = { name: string; labelSv?: string; labelEn?: string; abbr?: string; description?: string; minValue?: number; maxValue?: number; skills?: string[] };
export type SkillDef = { name: string; labelSv?: string; labelEn?: string; abbr?: string; attribute?: string; description?: string };

export type AttrKind = {
  attributeNames?: string[];
  attributes?: Record<string, AttrDef>;
  skillNames?: string[];
  skills?: Record<string, SkillDef>;
  freePointsTotal?: number;
  maxPointsPerField?: number;
  maxThirdEye?: number;
  xpPerPoint?: number;
};

type Row = Record<string, unknown>;

/** Trim label fields off an editor row into an object to spread (omit if blank). */
export function pickLabels(d: Row): { labelSv?: string; labelEn?: string; abbr?: string } {
  const out: { labelSv?: string; labelEn?: string; abbr?: string } = {};
  const sv = String(d.labelSv ?? "").trim();
  const en = String(d.labelEn ?? "").trim();
  // The short form is data too ("FoW", the "Stl" in "-1 Stl"); a save
  // that dropped it would leave old armor disadvantages unread.
  const abbr = String(d.abbr ?? "").trim();
  if (sv) out.labelSv = sv;
  if (en) out.labelEn = en;
  if (abbr) out.abbr = abbr;
  return out;
}

/** The attribute rows in `attributeNames` order; a name without a record gets an empty one. */
export function attributeRows(v: AttrKind): Row[] {
  return (v.attributeNames ?? []).map(
    (n) => (v.attributes?.[n] ?? { name: n, description: "", minValue: 0, maxValue: 0 }) as Row,
  );
}

/** The skill rows in `skillNames` order; a name without a record gets an empty one. */
export function skillRows(v: AttrKind): Row[] {
  return (v.skillNames ?? []).map((n) => (v.skills?.[n] ?? { name: n, attribute: "", description: "" }) as Row);
}

/** The names of the attribute rows that have one, for the skills' attribute picker. */
export function attributeNamesOf(rows: Row[]): string[] {
  return rows.map((d) => String(d.name ?? "").trim()).filter(Boolean);
}

/** The stored kind rebuilt from both lists, and the empty or repeated names that block saving. */
export function buildAttributesKind(
  v: AttrKind,
  nextAttrs: Row[],
  nextSkills: Row[],
  scalarPatch: Partial<AttrKind> = {},
): { value: Row; problems: string[] } {
  const keyedAttrs = keyRows(nextAttrs, (d) => String(d.name ?? ""), "Attribute");
  const keyedSkills = keyRows(nextSkills, (d) => String(d.name ?? ""), "Skill");
  const attributes: Record<string, AttrDef> = {};
  const attributeNames: string[] = [];
  for (const n of keyedAttrs.names) {
    const d = keyedAttrs.byName[n];
    attributeNames.push(n);
    attributes[n] = {
      name: n,
      ...pickLabels(d),
      description: String(d.description ?? ""),
      minValue: Number(d.minValue ?? 0),
      maxValue: Number(d.maxValue ?? 0),
      // skills[] is DERIVED from the skill list (each skill's `attribute` is the
      // source of truth) so the two representations never drift.
      skills: nextSkills
        .filter((s) => String(s.attribute ?? "") === n)
        .map((s) => String(s.name ?? "").trim())
        .filter(Boolean),
    };
  }
  const skills: Record<string, SkillDef> = {};
  const skillNames: string[] = [];
  for (const n of keyedSkills.names) {
    const s = keyedSkills.byName[n];
    skillNames.push(n);
    skills[n] = { name: n, ...pickLabels(s), attribute: String(s.attribute ?? ""), description: String(s.description ?? "") };
  }
  return {
    value: { ...v, ...scalarPatch, attributeNames, attributes, skillNames, skills },
    problems: [...keyedAttrs.problems, ...keyedSkills.problems],
  };
}
