"use client";

import { useState } from "react";
import type { Field } from "./specs";
import { FieldInput, type OptionSources } from "./field-input";
import { buildPalettes, paletteRows, type PaletteVal } from "@/lib/system-admin/palettes-kind";

const PALETTE_COLOR_KEYS = [
  "bg-base",
  "bg-surface",
  "bg-elevated",
  "bg-overlay",
  "text-base",
  "text-muted",
  "text-faint",
  "accent-gold",
  "accent-gold-dim",
  "accent-purple",
  "border",
  "border-hover",
];

const PALETTE_FIELDS: Field[] = [
  { key: "id", label: "ID (stable key)", type: "text" },
  { key: "label", label: "Label", type: "text" },
  { key: "description", label: "Description", type: "text" },
  { key: "descriptionSv", label: "Description (Swedish)", type: "text" },
  { key: "colors", label: "Colors", type: "object", fields: PALETTE_COLOR_KEYS.map((k) => ({ key: k, label: k, type: "text" as const })) },
];

/** The user-selectable colour palettes as a list, one row per palette. */
export function PalettesEditor({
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
  const rec = value as Record<string, PaletteVal>;
  // The rows are the editor's state; the keyed record is built from them.
  const [defs, setDefs] = useState<Record<string, unknown>[]>(() => paletteRows(rec));
  const emit = (next: Record<string, unknown>[]) => {
    setDefs(next);
    const built = buildPalettes(next);
    onProblems(built.problems);
    onChange(built.value as Record<string, unknown>);
  };
  return (
    <div className="space-y-2">
      <p className="text-xs text-text-muted">
        User-selectable colour palettes (Settings → theme picker). Values are hex/CSS colours; keys map to the
        <code className="mx-1">--color-*</code> variables.
      </p>
      <FieldInput
        field={{ key: "palettes", label: "Palettes", type: "objectlist", itemLabel: "palette", fields: PALETTE_FIELDS }}
        value={defs}
        sources={sources}
        onChange={(next) => emit(next as Record<string, unknown>[])}
      />
    </div>
  );
}
