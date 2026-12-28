"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { KindSpec } from "./specs";
import { FieldInput, type OptionSources } from "./field-input";
import { FieldRow } from "./field-row";
import { unnamedLabel } from "@/lib/system-admin/named-rows";
import { blankEntry } from "@/lib/system-admin/editor-values";

/** A kind grouped by class name (spell lists): one block of rows per class. */
export function GroupedEditor({
  spec,
  value,
  onChange,
  sources,
}: {
  spec: Extract<KindSpec, { shape: "grouped" }>;
  value: Record<string, Record<string, unknown>[]>;
  onChange: (v: Record<string, Record<string, unknown>[]>) => void;
  sources: OptionSources;
}) {
  // Group keys are class names; offer classes not yet present to add.
  const classesQ = useQuery({
    queryKey: ["sa", "classes"],
    queryFn: () => api<{ data: { names?: string[] } }>("/api/system-admin/classes"),
  });
  const classNames = classesQ.data?.data?.names ?? [];
  const groups = Object.keys(value);
  const missing = classNames.filter((c) => !groups.includes(c));

  return (
    <div className="space-y-4">
      {groups.map((group) => {
        const rows = value[group] ?? [];
        const setRows = (next: Record<string, unknown>[]) => onChange({ ...value, [group]: next });
        return (
          <div key={group} className="rounded-lg border border-border bg-bg-surface p-3">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="font-display text-accent-gold">{group}</h3>
              <button
                type="button"
                className="text-xs text-text-muted hover:text-accent-red"
                onClick={() => {
                  const next = { ...value };
                  delete next[group];
                  onChange(next);
                }}
              >
                Remove {group}
              </button>
            </div>
            <div className="space-y-2">
              {rows.map((row, i) => (
                <details key={i} className="rounded border border-border/60 p-2">
                  <summary className="cursor-pointer text-sm text-text-base">{String(row.name ?? "") || unnamedLabel(i)}</summary>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    {spec.row.map((f) => (
                      <FieldRow key={f.key} field={f} className="block text-xs text-text-muted">
                        <FieldInput
                          field={f}
                          value={row[f.key]}
                          onChange={(v) => {
                            const next = [...rows];
                            next[i] = { ...row, [f.key]: v };
                            setRows(next);
                          }}
                          sources={sources}
                        />
                      </FieldRow>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="mt-2 text-xs text-text-muted hover:text-accent-red"
                    onClick={() => setRows(rows.filter((_, j) => j !== i))}
                  >
                    Delete spell
                  </button>
                </details>
              ))}
              <button
                type="button"
                className="text-xs text-accent-gold hover:underline"
                onClick={() => setRows([...rows, { ...blankEntry(spec.row), name: "New spell" }])}
              >
                + Add spell to {group}
              </button>
            </div>
          </div>
        );
      })}
      {missing.length > 0 && (
        <div className="flex items-center gap-2">
          <span className="text-sm text-text-muted">Add spell list for class:</span>
          <select
            className="rounded border border-border bg-bg-base px-2 py-1.5 text-sm"
            value=""
            onChange={(e) => {
              if (e.target.value) onChange({ ...value, [e.target.value]: [] });
            }}
          >
            <option value="">Choose…</option>
            {missing.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}
