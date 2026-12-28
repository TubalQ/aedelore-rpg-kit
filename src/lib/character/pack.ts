// Adding to a character's own pack: a stack joins a row that is
// the same thing (name, description, and what gear it is), up to the cap,
// and what is left becomes new rows, each with a fresh row id. A
// purchase and a piece taken off join a row of the same thing whatever its
// description says (the player's own note on it), and the row keeps it.
// Finding the row a give, a steal or a sale names, by its id.
//
// A row that is rewritten keeps every key it has (its id, and any a newer
// release wrote): the code here spreads the stored row and changes only what
// it means to change.

import { INVENTORY_LIMITS, InventoryItemSchema, type InventoryItem, type PackRowRef } from "@/lib/schemas/character";
import type { Row } from "@/lib/character/raw-data";
import { newRowId, packRowIds } from "@/lib/character/row-id";

/**
 * Whether two rows are the same thing apart from their description: name,
 * the same gear reference (or none on both), both starting gear or
 * neither, and both free picks or neither, so a starting piece never stacks
 * with a bought one and a free pick never with gear the character owns.
 */
function sameKind(a: InventoryItem, b: InventoryItem): boolean {
  return (
    a.name === b.name &&
    JSON.stringify(a.ref ?? null) === JSON.stringify(b.ref ?? null) &&
    (a.starting === true) === (b.starting === true) &&
    (a.free === true) === (b.free === true)
  );
}

/**
 * Whether a pack row is a free pick taken off: a base piece (with a `ref`)
 * marked `free`. It stays with the character that has it: a give and a
 * theft never move it (player-give.ts, steal-items.ts).
 */
export function isFreePickRow(row: Pick<InventoryItem, "ref" | "free">): boolean {
  return row.ref !== undefined && row.free === true;
}

/** Whether two rows are the same thing: the same kind and the same description. */
function sameThing(a: InventoryItem, b: InventoryItem): boolean {
  return sameKind(a, b) && a.description === b.description;
}

export interface AddToPackOptions {
  /**
   * Join a row of the same kind whatever its description says (a purchase,
   * a piece taken off): the rows with the same description first, then the
   * others, each in pack order. The row keeps its description. A give or a
   * steal leaves it out, so a row only joins one with the same description.
   */
  anyDescription?: boolean;
}

/**
 * The pack with `count` of `item` added: onto the first rows that are the
 * same thing (which keep their ids and every other key), the rest of what
 * does not fit under the cap as new rows with ids no row in the pack has.
 */
export function addToPack<T extends Row | InventoryItem>(
  pack: readonly T[],
  item: InventoryItem,
  count: number,
  options: AddToPackOptions = {},
): (T | InventoryItem)[] {
  const out: (T | InventoryItem)[] = [...pack];
  const taken = packRowIds(pack);
  const rows = pack.flatMap((row, index) => {
    const parsed = InventoryItemSchema.safeParse(row);
    return parsed.success ? [{ index, row: parsed.data }] : [];
  });
  const exact = rows.filter(({ row }) => sameThing(row, item));
  const loose = options.anyDescription ? rows.filter(({ row }) => sameKind(row, item) && !sameThing(row, item)) : [];
  let left = count;
  for (const { index, row } of [...exact, ...loose]) {
    if (left <= 0) break;
    const room = INVENTORY_LIMITS.quantity - row.quantity;
    if (room <= 0) continue;
    const added = Math.min(room, left);
    out[index] = { ...out[index], quantity: row.quantity + added };
    left -= added;
  }
  while (left > 0) {
    const added = Math.min(INVENTORY_LIMITS.quantity, left);
    const row = newPackRow(item, added, taken);
    taken.add(row.id);
    out.push(row);
    left -= added;
  }
  return out;
}

/**
 * A new pack row for `item`: what the thing is (and whether it is starting
 * gear or a free pick), with a fresh id that is not in `taken`. A row id is a
 * handle within one pack, so a row given or stolen does not bring the giver's
 * id (or any other key of the giver's row) along; the give leaves out the
 * starting marker before it gets here (planPlayerGive), and never moves a
 * free pick (isFreePickRow). A free pick taken off keeps its marker.
 */
export function newPackRow(item: InventoryItem, quantity: number, taken: ReadonlySet<string>): InventoryItem & { id: string } {
  const { name, description, ref } = item;
  const id = newRowId(taken);
  const row = ref ? { id, name, description, quantity, ref } : { id, name, description, quantity };
  const marked = item.starting ? { ...row, starting: true as const } : row;
  return ref && item.free ? { ...marked, free: true } : marked;
}

/**
 * The pack row a request names, with where it is now; null when it is gone.
 * Only the row with that id counts: never an index, which could have come to
 * name another row. A row moved or edited in another tab is still the row the
 * player picked, and a row that is gone is refused instead of another one
 * moved.
 */
export function findPackRow(pack: readonly Row[], ref: PackRowRef): { index: number; item: InventoryItem } | null {
  for (let index = 0; index < pack.length; index++) {
    const parsed = InventoryItemSchema.safeParse(pack[index]);
    if (parsed.success && parsed.data.id === ref.rowId) return { index, item: parsed.data };
  }
  return null;
}
