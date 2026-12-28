"use client";

import { useState } from "react";
import { labelFields, type Field } from "./specs";
import { FieldInput, type OptionSources } from "./field-input";
import {
  attributeNamesOf,
  attributeRows,
  buildAttributesKind,
  skillRows,
  type AttrKind,
} from "@/lib/system-admin/attributes-kind";

const SCALAR_FIELDS: { key: "freePointsTotal" | "maxPointsPerField" | "maxThirdEye" | "xpPerPoint"; label: string }[] = [
  { key: "freePointsTotal", label: "Free points at creation" },
  { key: "maxPointsPerField", label: "Max points per attribute/skill (creation)" },
  { key: "xpPerPoint", label: "XP cost per point (after creation)" },
];

const ATTR_DEF_FIELDS: Field[] = [
  { key: "name", label: "Name", type: "text" },
  ...labelFields,
  { key: "abbr", label: "Short form (party overview; blank = first three letters)", type: "text" },
  { key: "description", label: "Description", type: "textarea" },
];

/** The attributes kind as two lists, attributes and skills, plus the rules scalars. */
export function AttributesEditor({
  value,
  onChange,
  onProblems,
  sources,
}: {
  value: Record<string, unknown>;
  onChange: (v: Record<string, unknown>) => void;
  onProblems: (problems: string[]) => void;
  sources: OptionSources;
}) {
  const v = value as AttrKind;
  // Both lists are the editor's state; the keyed shape is built from them.
  const [attrDefs, setAttrDefs] = useState<Record<string, unknown>[]>(() => attributeRows(v));
  const [skillDefs, setSkillDefs] = useState<Record<string, unknown>[]>(() => skillRows(v));
  const attrNames = attributeNamesOf(attrDefs);

  const emit = (
    nextAttrs: Record<string, unknown>[],
    nextSkills: Record<string, unknown>[],
    scalarPatch: Partial<AttrKind> = {},
  ) => {
    setAttrDefs(nextAttrs);
    setSkillDefs(nextSkills);
    const built = buildAttributesKind(v, nextAttrs, nextSkills, scalarPatch);
    onProblems(built.problems);
    onChange(built.value);
  };

  const skillDefFields: Field[] = [
    { key: "name", label: "Name", type: "text" },
    ...labelFields,
    { key: "abbr", label: "Short form (armor disadvantages, \"-1 Stl\"; blank = the name)", type: "text" },
    { key: "attribute", label: "Attribute", type: "select", options: attrNames },
    { key: "description", label: "Description", type: "textarea" },
  ];

  return (
    <div className="space-y-5">
      <section className="space-y-2 rounded-lg border border-border bg-bg-surface p-4">
        <h3 className="font-display text-accent-gold">Attributes</h3>
        <FieldInput
          field={{ key: "attributes", label: "Attributes", type: "objectlist", itemLabel: "attribute", fields: ATTR_DEF_FIELDS }}
          value={attrDefs}
          sources={sources}
          onChange={(next) => emit(next as Record<string, unknown>[], skillDefs)}
        />
      </section>
      <section className="space-y-2 rounded-lg border border-border bg-bg-surface p-4">
        <h3 className="font-display text-accent-gold">Skills</h3>
        <p className="text-xs text-text-muted">Each skill belongs to one attribute – that link drives the character-sheet grouping.</p>
        <FieldInput
          field={{ key: "skills", label: "Skills", type: "objectlist", itemLabel: "skill", fields: skillDefFields }}
          value={skillDefs}
          sources={sources}
          onChange={(next) => emit(attrDefs, next as Record<string, unknown>[])}
        />
      </section>
      <section className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-bg-surface p-4">
        <h3 className="col-span-2 font-display text-accent-gold">Rules</h3>
        {SCALAR_FIELDS.map((f) => (
          <label key={f.key} className="block text-xs text-text-muted">
            {f.label}
            <input
              type="number"
              className="w-full rounded border border-border bg-bg-base px-2 py-1.5 text-sm text-text-base focus:border-accent-gold focus:outline-none"
              value={Number(v[f.key] ?? 0)}
              onChange={(e) => emit(attrDefs, skillDefs, { [f.key]: Number(e.target.value) })}
            />
          </label>
        ))}
      </section>
    </div>
  );
}
