// A character's data as it is stored (characters.data), read without the
// schema: the server's transactions and the planners work on the raw rows, so
// a field the schema does not know is kept as it is. Pure, so the browser can
// import it too.

/** A JSON object of the stored data, or one row of one of its lists. */
export type Row = Record<string, unknown>;

export function isRow(v: unknown): v is Row {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** The object rows of the list under `key`; empty when it is no list. */
export function rowsOf(data: Row, key: string): Row[] {
  const list = data[key];
  return Array.isArray(list) ? list.filter(isRow) : [];
}

/** The stored data as an object; empty when it is not one. */
export function dataOf(data: unknown): Row {
  return isRow(data) ? data : {};
}
