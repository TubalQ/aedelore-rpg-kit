"use client";

import type { KindSpec } from "./specs";
import { FieldInput, type OptionSources } from "./field-input";
import { FieldRow } from "./field-row";

/** A kind stored as one object of fields, with an accent colour picker when the spec has a palette. */
export function SingleEditor({
  spec,
  value,
  onChange,
  sources,
}: {
  spec: Extract<KindSpec, { shape: "single" }>;
  value: Record<string, unknown>;
  onChange: (v: Record<string, unknown>) => void;
  sources: OptionSources;
}) {
  const curAccent = String(value.accentColor ?? "");
  const selected = spec.palette?.find((p) => p.accent.toLowerCase() === curAccent.toLowerCase());

  return (
    <div className="max-w-2xl space-y-3 rounded-lg border border-border bg-bg-surface p-4">
      {spec.palette && (
        <label className="block text-xs text-text-muted">
          Accent colour
          <div className="flex items-center gap-2">
            <span
              className="h-6 w-6 shrink-0 rounded border border-border"
              style={{ backgroundColor: curAccent || "#888" }}
            />
            <select
              className="w-full rounded border border-border bg-bg-base px-2 py-1.5 text-sm text-text-base focus:border-accent-gold focus:outline-none"
              value={selected?.label ?? ""}
              onChange={(e) => {
                const p = spec.palette!.find((x) => x.label === e.target.value);
                if (p) onChange({ ...value, accentColor: p.accent, accentColorDim: p.dim });
              }}
            >
              {!selected && <option value="">Custom ({curAccent})</option>}
              {spec.palette.map((p) => (
                <option key={p.label} value={p.label}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
        </label>
      )}
      {spec.fields.map((f) => (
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
  );
}
