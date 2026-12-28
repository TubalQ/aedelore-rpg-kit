"use client";

import type { KindSpec } from "./specs";
import { FieldInput, type OptionSources } from "./field-input";
import { FieldRow } from "./field-row";
import { moveRow, unnamedLabel } from "@/lib/system-admin/named-rows";
import { blankEntry, orderChanged } from "@/lib/system-admin/editor-values";
import { ghost } from "./admin-styles";

/** A kind stored as one list of rows, with optional scalars above it and, when ordered, move buttons. */
export function ListEditor({
  spec,
  value,
  saved,
  onChange,
  sources,
}: {
  spec: Extract<KindSpec, { shape: "list" }>;
  value: Record<string, unknown>;
  /** The value on the server, for an ordered list: what a stored position means now. */
  saved?: unknown;
  onChange: (v: Record<string, unknown>) => void;
  sources: OptionSources;
}) {
  const rows = (value[spec.arrayKey] as Record<string, unknown>[]) ?? [];
  const commit = (next: Record<string, unknown>[]) => onChange({ ...value, [spec.arrayKey]: next });
  const move = (from: number, to: number) => commit(moveRow(rows, from, to));
  const moved = spec.ordered && orderChanged(saved, spec.arrayKey, rows);

  return (
    <div className="space-y-3">
      {spec.ordered && (
        <p className="text-xs text-text-muted">
          The row number is the step a character stands on. Moving a row, or adding or deleting one before the last,
          moves every character on a later step to another {spec.rowLabel ?? "row"}.
        </p>
      )}
      {moved && (
        <p role="alert" className="rounded border border-accent-red/50 bg-accent-red/10 px-3 py-2 text-xs text-accent-red">
          The order or number of {spec.rowLabel ?? "row"}s differs from the saved list. Characters keep their step
          number: after saving, a character on step n stands at row n of this list.
        </p>
      )}
      {spec.scalars && (
        <div className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-bg-surface p-3">
          {spec.scalars.map((f) => (
            <FieldRow key={f.key} field={f} className="block text-xs text-text-muted">
              <FieldInput
                field={f}
                value={value[f.key]}
                onChange={(v) => onChange({ ...value, [f.key]: v })}
                sources={sources}
              />
            </FieldRow>
          ))}
        </div>
      )}
      {rows.map((row, i) => (
        <details key={i} className="rounded-lg border border-border bg-bg-surface p-3" open={rows.length <= 8}>
          <summary className="cursor-pointer font-display text-text-base">
            {spec.ordered && `${i + 1}. `}
            {String(row.name ?? "") || unnamedLabel(i)}
          </summary>
          <div className="mt-3 grid grid-cols-2 gap-3">
            {spec.row.map((f) => (
              <FieldRow key={f.key} field={f} className="block text-xs text-text-muted">
                <FieldInput
                  field={f}
                  value={row[f.key]}
                  onChange={(v) => {
                    const next = [...rows];
                    next[i] = { ...row, [f.key]: v };
                    commit(next);
                  }}
                  sources={sources}
                />
              </FieldRow>
            ))}
          </div>
          <div className="mt-2 flex gap-3">
            {spec.ordered && (
              <>
                <button type="button" className="text-xs text-text-muted hover:text-accent-gold disabled:opacity-40" disabled={i === 0} onClick={() => move(i, i - 1)}>
                  ↑ Move up
                </button>
                <button type="button" className="text-xs text-text-muted hover:text-accent-gold disabled:opacity-40" disabled={i === rows.length - 1} onClick={() => move(i, i + 1)}>
                  ↓ Move down
                </button>
              </>
            )}
            <button
              type="button"
              className="text-xs text-text-muted hover:text-accent-red"
              onClick={() => commit(rows.filter((_, j) => j !== i))}
            >
              Delete row
            </button>
          </div>
        </details>
      ))}
      <button
        type="button"
        className={ghost}
        onClick={() => commit([...rows, { ...blankEntry(spec.row), name: "New" }])}
      >
        + Add {spec.rowLabel ?? spec.label.replace(/s$/, "")}
      </button>
    </div>
  );
}
