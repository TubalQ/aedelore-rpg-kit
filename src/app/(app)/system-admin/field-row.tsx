"use client";

import type { ReactNode } from "react";
import type { Field } from "./specs";

/** Field types whose editor holds several controls (sub-fields, list items, bonus lines). */
const GROUPS: ReadonlySet<Field["type"]> = new Set(["object", "objectlist", "stringlist", "numberlist", "bonuses"]);

/**
 * A field with its name: a <label> around the editor of a field with one
 * control, a <fieldset> named by its legend around one with several. A
 * label around several controls labels the first of them with all its text
 * (every sub-field's label included), so each control inside a group keeps
 * its own name only this way.
 */
export function FieldRow({ field, className, children }: { field: Field; className: string; children: ReactNode }) {
  if (GROUPS.has(field.type)) {
    return (
      <fieldset className={className}>
        <legend>{field.label}</legend>
        {children}
      </fieldset>
    );
  }
  return (
    <label className={className}>
      {field.label}
      {children}
    </label>
  );
}
