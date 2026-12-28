// Selling to the DM's shop: what of a character's pack the shop buys,
// what it pays, and what a sale changes in the data. The shop buys owned base
// gear from the pack, of any shop size, as long as the item has a price: a
// row that knows which weapon, armor piece or shield it is (`ref`) and is no
// free pick (isFreePickRow). Starting gear stays while the race and class
// step is open (startingGearLocked, isStartingGearRow), as for a give and a
// theft. Worn gear is taken off first; the DM's equipment and quest items
// are not in the pack, and ammunition, potions and rows the player wrote
// have no `ref`. Pure: the page shows these prices, and the shop endpoint
// (lib/db/queries/shop.ts) computes them again under the character's lock and
// pays only what the page showed.

import { type CharacterData, type InventoryItem, type PackRowRef } from "@/lib/schemas/character";
import type { GearKind } from "@/lib/schemas/shop";
import type { ShopRules } from "@/systems/types";
import { catalogGear } from "@/lib/character/gear-hp";
import { parsePrice, sellPercent, sellPrice, sellReduction, unitPrice } from "@/lib/domain/shop";
import { findPackRow, isFreePickRow } from "@/lib/character/pack";
import { isStartingGearRow } from "@/lib/character/starting-gear";
import type { Row } from "@/lib/character/raw-data";

/** Why the shop does not buy a pack row. */
export type NotSellable = "notGear" | "freePick" | "startingGear" | "noPrice";

/** What the shop pays for one of a pack row: the base item, its condition, and the price per unit in copper. */
export interface SellQuote {
  kind: GearKind;
  /** The base item's name, as the catalog has it. */
  name: string;
  /** HP left and full HP for armor and shields; null for a weapon, which has none. */
  hp: number | null;
  maxHp: number | null;
  unit: number;
}

/**
 * What the shop pays this character for one of the row, or why it does not
 * buy it. `startingLocked`: the character's starting gear stays with it
 * (startingGearLocked).
 */
export function sellQuote(
  row: Pick<InventoryItem, "ref" | "free" | "starting">,
  data: Pick<CharacterData, "worthiness">,
  shop: ShopRules,
  startingLocked: boolean,
): { ok: true; quote: SellQuote } | { ok: false; reason: NotSellable } {
  const ref = row.ref;
  if (!ref) return { ok: false, reason: "notGear" };
  if (isFreePickRow(row)) return { ok: false, reason: "freePick" };
  if (startingLocked && isStartingGearRow(row)) return { ok: false, reason: "startingGear" };
  const item = catalogGear(ref);
  const base = parsePrice(item?.cost, shop);
  if (!item || base === null) return { ok: false, reason: "noPrice" };
  const maxHp = item.maxHp !== null && item.maxHp > 0 ? item.maxHp : null;
  const hp = maxHp === null ? null : Math.min(maxHp, Math.max(0, ref.hp ?? maxHp));
  // Never more than the shop takes for it at the best Worthiness, whatever a
  // stored rules row says (rulesWrite refuses such a row on save): a sale
  // never pays for a purchase made again.
  const unit = Math.min(sellPrice(base, sellPercent(shop), sellReduction(data.worthiness, shop), hp, maxHp), unitPrice(base, -shop.discountPercent));
  return { ok: true, quote: { kind: ref.kind, name: ref.name, hp, maxHp, unit } };
}

/** A pack row the shop buys: its id (what the sale names), how many there are, and the quote. */
export interface SellableRow {
  rowId: string;
  label: string;
  description: string;
  quantity: number;
  quote: SellQuote;
}

/**
 * The rows of the pack the shop buys from this character, in pack order.
 * The page's parsed rows: each carries its id, which the sale names it by; a
 * row without one (none since every row has one) cannot be named and is
 * left out.
 */
export function sellableRows(data: Pick<CharacterData, "worthiness" | "inventory">, shop: ShopRules, startingLocked: boolean): SellableRow[] {
  return data.inventory.flatMap((row) => {
    if (!row.id) return [];
    const quoted = sellQuote(row, data, shop, startingLocked);
    if (!quoted.ok) return [];
    return [{ rowId: row.id, label: row.name, description: row.description, quantity: row.quantity, quote: quoted.quote }];
  });
}

export type SellPlan =
  | { ok: true; quote: SellQuote; total: number; patch: { inventory: Row[] } }
  | { ok: false; reason: "notHeld" }
  | { ok: false; reason: NotSellable; name: string };

/**
 * The sale of `quantity` of the pack row `ref` names: the pack without them
 * (the row keeps its id and every other key, with a smaller quantity, or goes
 * when all of it is sold) and what the shop pays, the unit price times the
 * quantity. `pack` is the stored pack read under the lock. "notHeld" when no
 * row has that id or it holds fewer than that; a row the shop does not buy
 * comes back with why and its name.
 */
export function planSell(
  pack: readonly Row[],
  ref: PackRowRef,
  quantity: number,
  data: Pick<CharacterData, "worthiness">,
  shop: ShopRules,
  startingLocked: boolean,
): SellPlan {
  const found = findPackRow(pack, ref);
  if (!found || found.item.quantity < quantity) return { ok: false, reason: "notHeld" };
  const quoted = sellQuote(found.item, data, shop, startingLocked);
  if (!quoted.ok) return { ok: false, reason: quoted.reason, name: found.item.name };
  const left = found.item.quantity - quantity;
  const inventory = left > 0 ? pack.map((r, i) => (i === found.index ? { ...r, quantity: left } : r)) : pack.filter((_, i) => i !== found.index);
  return { ok: true, quote: quoted.quote, total: quoted.quote.unit * quantity, patch: { inventory } };
}
