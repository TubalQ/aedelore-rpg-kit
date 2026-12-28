"use client";

import type { Field } from "./specs";
import { FieldInput, type OptionSources } from "./field-input";
import { FieldRow } from "./field-row";
import { unnamedLabel } from "@/lib/system-admin/named-rows";
import { blankListItem } from "@/lib/system-admin/editor-values";

/** A list of objects, one collapsible row per item, its summary the first field's value. */
export function ObjectListInput({
  field,
  value,
  onChange,
  sources,
}: {
  field: Extract<Field, { type: "objectlist" }>;
  value: unknown;
  onChange: (v: unknown) => void;
  sources: OptionSources;
}) {
  const items = (value as Record<string, unknown>[]) ?? [];
  const fields = field.fields;
  const commit = (next: Record<string, unknown>[]) => onChange(next);
  return (
    <div className="space-y-2">
      {items.map((item, i) => (
        <details key={i} className="rounded border border-border/60 p-2" open={items.length <= 8}>
          <summary className="cursor-pointer text-xs text-text-base">
            {String(item[fields[0].key] ?? "") || unnamedLabel(i)}
          </summary>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {fields.map((f) => (
              <FieldRow key={f.key} field={f} className="text-xs text-text-muted">
                <FieldInput
                  field={f}
                  value={item[f.key]}
                  sources={sources}
                  onChange={(v) => {
                    const next = [...items];
                    next[i] = { ...item, [f.key]: v };
                    commit(next);
                  }}
                />
              </FieldRow>
            ))}
          </div>
          <button
            type="button"
            className="mt-2 text-xs text-text-muted hover:text-accent-red"
            onClick={() => commit(items.filter((_, j) => j !== i))}
          >
            Delete
          </button>
        </details>
      ))}
      <button
        type="button"
        className="text-xs text-accent-gold hover:underline"
        onClick={() => commit([...items, blankListItem(fields)])}
      >
        + Add {field.itemLabel ?? "item"}
      </button>
    </div>
  );
}
