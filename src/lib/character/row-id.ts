// Pack row ids: every row a writer creates gets one, and the server
// fills one in where a write brings a row without (an older code version
// after a rollback, the MCP, a tab that has not been reloaded). An id is a
// handle within one character's pack: unique there, 12 lowercase hex
// characters (PACK_ROW_ID_PATTERN), drawn at random. Pure, so the browser
// mints the ids of the rows it adds itself.

import { PACK_ROW_ID_PATTERN } from "@/lib/schemas/character";
import { isRow } from "@/lib/character/raw-data";
import { deepEqual } from "@/lib/domain/character-patch";

/** Whether `v` is a well-formed row id. */
export function isPackRowId(v: unknown): v is string {
  return typeof v === "string" && PACK_ROW_ID_PATTERN.test(v);
}

/** The well-formed ids the rows carry. */
export function packRowIds(rows: readonly unknown[]): Set<string> {
  const ids = new Set<string>();
  for (const row of rows) if (isRow(row) && isPackRowId(row.id)) ids.add(row.id);
  return ids;
}

/**
 * A fresh row id that is not in `taken`. Six random bytes from
 * crypto.getRandomValues, which unlike randomUUID needs no secure context
 * and exists in Node and in every browser the app supports.
 */
export function newRowId(taken: ReadonlySet<string> = new Set()): string {
  const bytes = new Uint8Array(6);
  for (;;) {
    globalThis.crypto.getRandomValues(bytes);
    const id = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    if (!taken.has(id)) return id;
  }
}

/**
 * The list with an id on every object row: a row whose id is missing,
 * malformed, or already used by a row before it in the list gets a fresh
 * one, never one another row keeps. Rows with a well-formed unique id and
 * elements that are not objects stay as they are, in the same order. The
 * same list comes back when nothing changed; a value that is not a list
 * comes back as it is.
 */
export function withRowIds(rows: unknown): unknown {
  if (!Array.isArray(rows)) return rows;
  const taken = packRowIds(rows);
  const seen = new Set<string>();
  let changed = false;
  const out = rows.map((row: unknown) => {
    if (!isRow(row)) return row;
    if (isPackRowId(row.id) && !seen.has(row.id)) {
      seen.add(row.id);
      return row;
    }
    const id = newRowId(taken);
    taken.add(id);
    changed = true;
    return { ...row, id };
  });
  return changed ? out : rows;
}

/**
 * The list with the stored row's id on each object row that has no
 * well-formed id and is otherwise equal to the stored row at the same index,
 * unless another row in the list already has that id. A tab of the previous
 * code version (or one loaded before every row had an id) sends its rows
 * without the ids the server gave them: with them filled in, a row it did not
 * change keeps its id, and a save of it (or the base it was taken from)
 * compares equal to what is stored. The same list comes back when nothing
 * changed; a value that is not a list comes back as it is.
 */
export function withStoredRowIds(rows: unknown, stored: unknown): unknown {
  if (!Array.isArray(rows) || !Array.isArray(stored)) return rows;
  const taken = packRowIds(rows);
  let changed = false;
  const out = rows.map((row: unknown, i: number) => {
    const from: unknown = stored[i];
    if (!isRow(row) || isPackRowId(row.id) || !isRow(from) || !isPackRowId(from.id) || taken.has(from.id)) return row;
    // deepEqual counts an undefined member as missing.
    if (!deepEqual({ ...row, id: undefined }, { ...from, id: undefined })) return row;
    taken.add(from.id);
    changed = true;
    return { ...row, id: from.id };
  });
  return changed ? out : rows;
}
