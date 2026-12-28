// User-selectable colour palettes: a plain Record<id, {label, description,
// colors}>. Edited as a list (add/edit/delete); normalized back to the record.

import { keyRows } from "./named-rows";

export type PaletteVal = { label?: string; description?: string; descriptionSv?: string; colors?: Record<string, string> };

type Row = Record<string, unknown>;

/** One editor row per palette, its id as a field. */
export function paletteRows(rec: Record<string, PaletteVal>): Row[] {
  return Object.entries(rec).map(([id, p]) => ({
    id,
    label: p.label ?? "",
    description: p.description ?? "",
    descriptionSv: p.descriptionSv ?? "",
    colors: p.colors ?? {},
  }));
}

/** The stored record rebuilt from the rows, and the empty or repeated IDs that block saving. */
export function buildPalettes(rows: Row[]): { value: Record<string, PaletteVal>; problems: string[] } {
  const keyed = keyRows(rows, (d) => String(d.id ?? ""), "Palette", "ID");
  const out: Record<string, PaletteVal> = {};
  for (const id of keyed.names) {
    const d = keyed.byName[id];
    out[id] = {
      label: String(d.label ?? ""),
      description: String(d.description ?? ""),
      ...(String(d.descriptionSv ?? "").trim() ? { descriptionSv: String(d.descriptionSv).trim() } : {}),
      colors: (d.colors as Record<string, string>) ?? {},
    };
  }
  return { value: out, problems: keyed.problems };
}
