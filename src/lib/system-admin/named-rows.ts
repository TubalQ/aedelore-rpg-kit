// The game system editor edits name-keyed records (races, classes, attributes,
// skills, palettes) as lists of rows. The stored shape is keyed by name, so it
// is rebuilt from the rows. The rows themselves stay the editor's state:
// rebuilding the editor from the keyed shape on every keystroke meant that
// typing through an existing name overwrote that entry, and clearing a name
// deleted its entry. Empty and duplicate names are reported as problems that
// block saving instead.

export interface KeyedRows<T> {
  names: string[];
  byName: Record<string, T>;
  problems: string[];
}

/**
 * Keys rows by `keyOf(row)`. Rows with an empty or repeated key are left out and reported.
 * `keyWord` names the key in the report: palettes are keyed by their ID, not a name.
 */
export function keyRows<T>(rows: readonly T[], keyOf: (row: T) => string, label: string, keyWord: "name" | "ID" = "name"): KeyedRows<T> {
  const names: string[] = [];
  const byName: Record<string, T> = {};
  const problems: string[] = [];
  const seen = new Set<string>();
  rows.forEach((row, i) => {
    const key = keyOf(row).trim();
    if (!key) {
      problems.push(`${label} ${i + 1} needs ${keyWord === "ID" ? "an ID" : "a name"}.`);
      return;
    }
    if (seen.has(key)) {
      problems.push(`${label} "${key}" appears more than once.`);
      return;
    }
    seen.add(key);
    names.push(key);
    byName[key] = row;
  });
  return { names, byName, problems };
}

/**
 * The editor's label for a row without a name, the same in every list. The
 * number is the one the "needs a name" report uses.
 */
export function unnamedLabel(index: number): string {
  return `(unnamed #${index + 1})`;
}

/**
 * The rows with one moved from `from` to `to`, for lists where the position
 * means something (the Void corruption stages: row 1 is step 1). An index
 * outside the list leaves the rows as they are.
 */
export function moveRow<T>(rows: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= rows.length || to >= rows.length) return [...rows];
  const next = [...rows];
  const [row] = next.splice(from, 1);
  next.splice(to, 0, row);
  return next;
}

/**
 * Whether an ordered list's rows moved, or the list got longer or shorter,
 * compared with the saved names. Characters store a position in such a list
 * (the Void corruption step), so either one changes what a stored position
 * means. A row renamed in its place moves nothing.
 */
export function positionsChanged(saved: readonly string[], rows: readonly string[]): boolean {
  if (saved.length !== rows.length) return true;
  const norm = (s: string): string => s.trim().toLowerCase();
  const before = saved.map(norm);
  return rows.some((name, i) => norm(name) !== before[i] && before.includes(norm(name)));
}
