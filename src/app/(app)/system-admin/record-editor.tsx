"use client";

import { useState } from "react";
import type { KindSpec } from "./specs";
import { FieldInput, type OptionSources } from "./field-input";
import { FieldRow } from "./field-row";
import { keyRows, unnamedLabel } from "@/lib/system-admin/named-rows";
import { blankEntry } from "@/lib/system-admin/editor-values";
import { ghost } from "./admin-styles";

export type RecordVal = { names: string[]; data: Record<string, Record<string, unknown>> };

/** A name-keyed kind (races, classes) as one collapsible row per entry. */
export function RecordEditor({
  spec,
  value,
  onChange,
  onProblems,
  sources,
}: {
  spec: Extract<KindSpec, { shape: "record" }>;
  value: RecordVal;
  onChange: (v: RecordVal) => void;
  onProblems: (problems: string[]) => void;
  sources: OptionSources;
}) {
  // The rows are the editor's state, in `names` order; the keyed shape is built
  // from them (see lib/system-admin/named-rows.ts).
  const [entries, setEntries] = useState<Record<string, unknown>[]>(() =>
    value.names.map((n) => value.data[n] ?? { name: n }),
  );

  const commit = (next: Record<string, unknown>[]) => {
    setEntries(next);
    const keyed = keyRows(next, (e) => String(e.name ?? ""), spec.rowLabel ?? spec.label.replace(/s$/, ""));
    onChange({ names: keyed.names, data: keyed.byName });
    onProblems(keyed.problems);
  };

  return (
    <div className="space-y-3">
      {entries.map((entry, i) => (
        <details key={i} className="rounded-lg border border-border bg-bg-surface p-3" open={entries.length <= 6}>
          <summary className="cursor-pointer font-display text-text-base">
            {String(entry.name ?? "") || unnamedLabel(i)}
          </summary>
          <div className="mt-3 space-y-3">
            {spec.entry.map((f) => (
              <FieldRow key={f.key} field={f} className="block text-xs text-text-muted">
                <FieldInput
                  field={f}
                  value={entry[f.key]}
                  onChange={(v) => {
                    const next = [...entries];
                    next[i] = { ...entry, [f.key]: v };
                    commit(next);
                  }}
                  sources={sources}
                />
              </FieldRow>
            ))}
            <button
              type="button"
              className="text-xs text-text-muted hover:text-accent-red"
              onClick={() => commit(entries.filter((_, j) => j !== i))}
            >
              Delete {String(entry.name) || "entry"}
            </button>
          </div>
        </details>
      ))}
      <button
        type="button"
        className={ghost}
        onClick={() => commit([...entries, { ...blankEntry(spec.entry), name: "New" }])}
      >
        + Add {spec.rowLabel ?? spec.label.replace(/s$/, "")}
      </button>
    </div>
  );
}
