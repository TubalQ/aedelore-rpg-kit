// The shape of the specs that drive the game system editor: a field of a row or
// entry, a curated accent pair, and the four shapes an editable kind can have.

export type OptionSource = "attributes" | "weapons" | "bodyparts" | "classes";

export type Field =
  | { key: string; label: string; type: "text" }
  | { key: string; label: string; type: "textarea" }
  // `fallback`: what the game reads when the stored value is missing, shown
  // in its place so the editor never shows a rule the game does not use.
  | { key: string; label: string; type: "number"; fallback?: number }
  | { key: string; label: string; type: "select"; options: string[] | OptionSource }
  // bonuses: stat and value rows plus free-text notes, saved in the structured
  // form; `lines` keeps them as text lines ("+2 Insight", the Void stages).
  // `extraStats` are stats besides the attributes and skills a bonus may name.
  | { key: string; label: string; type: "bonuses"; lines?: boolean; extraStats?: readonly string[] }
  | { key: string; label: string; type: "checkbox" }
  // stringlist: a repeatable array of plain strings (add/delete).
  | { key: string; label: string; type: "stringlist"; itemLabel?: string }
  // numberlist: a repeatable array of whole numbers (add/delete).
  | { key: string; label: string; type: "numberlist"; itemLabel?: string }
  | { key: string; label: string; type: "object"; fields: Field[] }
  // objectlist: a repeatable array of objects, each with `fields` (add/delete).
  | { key: string; label: string; type: "objectlist"; itemLabel?: string; fields: Field[] };

export type Palette = { label: string; accent: string; dim: string };

export type KindSpec =
  // `rowLabel` names one entry on the add button when the label is not a plain plural.
  | { shape: "record"; label: string; entry: Field[]; rowLabel?: string }
  // list: rows under arrayKey, plus optional top-level `scalars` (e.g. baseAc).
  // `ordered`: the position means something (a stage's step), so rows are
  // numbered and can be moved. `rowLabel` names one row on the add button.
  | { shape: "list"; label: string; arrayKey: string; row: Field[]; scalars?: Field[]; ordered?: boolean; rowLabel?: string }
  // grouped: a Record<groupKey, row[]> - e.g. spells keyed by class name.
  | { shape: "grouped"; label: string; groupSource: "classes"; row: Field[] }
  // single: one object - e.g. theme. `palette` renders one dropdown that sets
  // accentColor + accentColorDim together (curated pairs that look good).
  | { shape: "single"; label: string; fields: Field[]; palette?: Palette[] };
