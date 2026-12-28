// The living shop's roll: what a visit to a small, medium or large shop has
// on its shelf, at what price and how many, which item is the day's find, and
// who keeps the shop. Pure, with the randomness passed in, so a test rolls
// with fixed numbers; the shop endpoint passes node:crypto's randomInt and
// stores the result (lib/db/queries/shop.ts). Nothing here is rolled again
// when the stock is read: every page and the MCP read what was stored.

import type { CatalogSize } from "@/lib/schemas/shop";
import type { ShopMerchantData, ShopRules } from "@/systems/types";
import { shopVisitRules, type Range } from "@/lib/domain/shop";
import { stockCatalog, stockGroup, type ShopOffer, type StockRow } from "@/lib/character/shop";

/** A whole number from `min` up to but not including `maxExclusive`, as node:crypto's randomInt gives it. */
export type RandomInt = (min: number, maxExclusive: number) => number;

/** A stock row to store, in the order the shelf lists it. */
export type PlannedStockRow = StockRow & { sortOrder: number };

/** A visit's roll: its stock and its merchant (null when the rules list none for the size). */
export interface PlannedStock {
  rows: PlannedStockRow[];
  merchant: ShopMerchantData | null;
}

/** A whole number in the range, both ends included. */
function inRange(r: Range, rand: RandomInt): number {
  return r.max <= r.min ? r.min : rand(r.min, r.max + 1);
}

/** `count` of `items` picked without putting any back, in a random order. */
function pick<T>(items: readonly T[], count: number, rand: RandomInt): T[] {
  const pool = [...items];
  const out: T[] = [];
  while (out.length < count && pool.length > 0) {
    const [taken] = pool.splice(rand(0, pool.length), 1);
    out.push(taken);
  }
  return out;
}

/** A price moved by `percent` (negative is cheaper), rounded to a whole copper and never below 1. */
function moved(base: number, percent: number): number {
  return Math.max(1, Math.round((base * (100 + percent)) / 100));
}

const isGear = (o: ShopOffer): boolean => o.kind === "weapon" || o.kind === "armor" || o.kind === "shield";

/**
 * A new visit to a shop of `size`: every potion the shop sells and the
 * size's ammunition, and a share of the size's weapons, armor and shields
 * (rules.shop.share, at least one weapon and one armor piece when the
 * catalog has them), picked at random. Each gets a price within
 * priceSpreadPercent of the catalog's either way and a stock (stock for
 * gear, potionStock for potions and ammunition). One piece of gear is the
 * day's find: dealPercent cheaper than the catalog, and only one of it. The
 * merchant is one of the rules' merchants who keep shops of the size.
 */
export function planShopStock(size: CatalogSize, shop: ShopRules, rand: RandomInt): PlannedStock {
  const rules = shopVisitRules(shop);
  const catalog = stockCatalog(size, shop);
  const gear = catalog.filter(isGear);
  const count = Math.round((gear.length * rules.share[size]) / 100);

  // A weapon and an armor piece first, when there are any, then the rest of the share.
  const chosen = new Set<ShopOffer>();
  for (const kind of ["weapon", "armor"] as const) {
    const [one] = pick(gear.filter((o) => o.kind === kind), 1, rand);
    if (one) chosen.add(one);
  }
  for (const o of pick(gear.filter((o) => !chosen.has(o)), Math.max(0, count - chosen.size), rand)) chosen.add(o);

  const shelf = catalog.filter((o) => !isGear(o) || chosen.has(o));
  const spread = rules.priceSpreadPercent;
  const rows: PlannedStockRow[] = shelf.map((o, i) => ({
    kind: o.kind,
    name: o.name,
    group: stockGroup(o),
    listBase: o.base,
    base: moved(o.base, inRange({ min: -spread, max: spread }, rand)),
    stock: inRange(isGear(o) ? rules.stock[size] : rules.potionStock[size], rand),
    deal: false,
    sortOrder: i,
  }));

  const deals = rows.filter((r) => r.kind === "weapon" || r.kind === "armor" || r.kind === "shield");
  const [deal] = pick(deals, 1, rand);
  if (deal) {
    deal.deal = true;
    deal.stock = 1;
    deal.base = moved(deal.listBase, -inRange(rules.dealPercent, rand));
  }

  const keepers = rules.merchants.filter((m) => m.sizes.includes(size));
  const [merchant] = pick(keepers, 1, rand);
  return { rows, merchant: merchant ?? null };
}
