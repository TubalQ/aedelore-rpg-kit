// The player's own pack: the owner adds, edits and removes rows, and
// changes a row's quantity. Each change is a patch of the whole list, saved
// through the sheet's normal save.

import { INVENTORY_LIMITS, InventoryItemSchema, type CharacterData, type InventoryItem } from "@/lib/schemas/character";
import { newPackRow } from "@/lib/character/pack";
import { packRowIds } from "@/lib/character/row-id";

type PackPatch = Pick<CharacterData, "inventory">;

/** A pack row as the form holds it, before it is checked. */
export type PackDraft = { name: string; description: string; quantity: number };

export const EMPTY_PACK_DRAFT: PackDraft = { name: "", description: "", quantity: 1 };

/** The fields of a row the edit form holds; the rest of the row is not the form's. */
export function packDraftOf(item: InventoryItem): PackDraft {
  return { name: item.name, description: item.description, quantity: item.quantity };
}

/** The row the draft makes, checked with the schema the server reads; null when it has no name. */
export function packItemFromDraft(draft: PackDraft): InventoryItem | null {
  const parsed = InventoryItemSchema.safeParse(draft);
  return parsed.success ? parsed.data : null;
}

/** The pack with `item` as a new row at the end, with a fresh row id (newPackRow). */
export function addPackItemPatch(data: CharacterData, item: InventoryItem): PackPatch {
  return { inventory: [...data.inventory, newPackRow(item, item.quantity, packRowIds(data.inventory))] };
}

/**
 * Row `index` with what the edit form holds: its name, description and
 * quantity. Everything else the row has stays: its id, what gear it is, and
 * any key a newer release wrote. A gear row (with a `ref`) keeps the quantity
 * it has now: the form cannot change it, and the count the form captured
 * when it opened may be stale (a give or a theft meanwhile), which the server
 * would refuse as owned gear made (ownedGearGrowth).
 */
export function replacePackItemPatch(data: CharacterData, index: number, edit: PackDraft): PackPatch {
  return {
    inventory: data.inventory.map((row, i) =>
      i === index ? { ...row, name: edit.name, description: edit.description, quantity: row.ref !== undefined ? row.quantity : edit.quantity } : row,
    ),
  };
}

export function removePackItemPatch(data: CharacterData, index: number): PackPatch {
  return { inventory: data.inventory.filter((_, i) => i !== index) };
}

/** The row with a new quantity (kept within 1 and the limit), or null when nothing changes. */
export function packQuantityPatch(data: CharacterData, index: number, quantity: number): PackPatch | null {
  const row = data.inventory[index];
  const next = Math.min(INVENTORY_LIMITS.quantity, Math.max(1, Math.trunc(quantity)));
  if (!row || next === row.quantity) return null;
  return { inventory: data.inventory.map((r, i) => (i === index ? { ...r, quantity: next } : r)) };
}
