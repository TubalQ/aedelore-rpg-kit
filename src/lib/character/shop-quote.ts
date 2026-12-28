// The open shop as one character sees it, for a client that cannot work the
// prices out itself (the MCP): what it can buy at its prices after
// Worthiness (a catalog size's stored stock of the visit, at the visit's
// price and with its haggle, or the DM's own equipment in the custom shop), the repairs of its worn armor and shield and of its priced DM
// items, and what of its pack the shop buys. Pure, and made only of the
// functions the shop dialog and the shop endpoint use (shop.ts, shop-dm.ts,
// shop-sell.ts, domain/shop.ts), so a total read here is the total the
// endpoint charges: unit times quantity for a purchase (stockUnitPrice) and a sale
// (planSell), one DM item's price for a purchase from the custom shop
// (dmBuyPrice), the sum of the listed prices for a repair (planRepair).
//
// Each offer and each sellable row carries `request`: the part of the body
// the purchase or the sale sends, so a client echoes it back with `expected`
// (and `quantity` when `takesQuantity`) without knowing the actions.

import type { CharacterData } from "@/lib/schemas/character";
import {
  SHOP_QUANTITY_MAX,
  buyDmName,
  dmRepairSlotId,
  type CatalogSize,
  type GearKind,
  type ShopAction,
  type ShopDmOffer,
  type ShopDmSource,
  type ShopHaggle,
  type ShopKind,
  type ShopMerchant,
} from "@/lib/schemas/shop";
import type { StashEquipment } from "@/lib/schemas/stash";
import type { ShopRules } from "@/systems/types";
import { characterPercent, offerRoom, repairs, stockOffers, stockUnitPrice, type StockRow } from "@/lib/character/shop";
import { dmBuyPrice, dmOffers } from "@/lib/character/shop-dm";
import { holdsEntry } from "@/lib/stash/holdings";
import { sellableRows } from "@/lib/character/shop-sell";
import { groupLabel, offerLabel } from "@/lib/character/shop-labels";
import { formatPrice, isCatalogSize, purseValue, type Purse } from "@/lib/domain/shop";

/** One thing of the game's catalog the character can buy, at its price. */
export interface QuoteCatalogOffer {
  /** Not the DM's: the catalog's own words. */
  dm: false;
  /** Stable within one quote: kind, list and name. */
  key: string;
  kind: ShopKind;
  /** The item's name; a potion's id. */
  name: string;
  /** The name in English (a potion's label). */
  label: string;
  /** The weapon's category or the armor's body part; the kind for the rest. */
  group: string;
  groupLabel: string | null;
  detail: string;
  /** One item's price in copper after Worthiness and the visit's haggle, and as the wiki writes prices. */
  unit: number;
  unitText: string;
  /** The catalog's price before Worthiness, and this visit's (lower or higher by the roll, or the day's find), in copper. */
  listBase: number;
  base: number;
  /** The game data's price now, which the price's floor also counts (stockFloor). */
  catalogBase: number;
  /** How many are left this visit. */
  stock: number;
  soldOut: boolean;
  /** The day's find. */
  deal: boolean;
  /** How many more of a potion the character can carry; null for gear. */
  room: number | null;
  /** The most one purchase takes: 0 while it is sold out or the potion is at its cap. */
  maxQuantity: number;
  /** Whether the purchase sends a quantity. */
  takesQuantity: boolean;
  request: Omit<Extract<ShopAction, { action: "buy" }>, "quantity" | "expected">;
}

/**
 * A piece of the DM's equipment the custom shop sells, at this character's
 * price. Its name, detail and equipment are the DM's words. One is bought at
 * a time and a character holds one of each: `maxQuantity` is 0 while it is
 * sold out or already held, else 1.
 */
export interface QuoteDmOffer {
  dm: true;
  /** Stable within one quote: "dm:" and the stash entry's id. */
  key: string;
  kind: "equipment";
  stashId: number;
  /** The item's name as the DM wrote it (name and label are the same). */
  name: string;
  label: string;
  /** The equipment's type (weapon, armor, shield, misc). */
  group: string;
  groupLabel: null;
  /** Its stats and description in one line, from what the DM wrote. */
  detail: string;
  unit: number;
  unitText: string;
  /** How many are left. */
  stock: number;
  soldOut: boolean;
  /** The character already holds it: one of each. */
  held: boolean;
  room: null;
  maxQuantity: number;
  takesQuantity: false;
  request: Omit<Extract<ShopAction, { action: "buyDm" }>, "expected">;
  equipment: StashEquipment;
}

/** One thing the character can buy: from the catalog, or the DM's own equipment in the custom shop (`dm`). */
export type QuoteOffer = QuoteCatalogOffer | QuoteDmOffer;

/** A worn piece the shop repairs, with its price. */
export interface QuoteRepair {
  slot: string;
  /** A held DM item (its slot is dmRepairSlot): its name is the DM's words. */
  dm: boolean;
  name: string;
  hp: number;
  maxHp: number;
  price: number;
  priceText: string;
}

/** A pack row the shop buys, at what it pays for one. */
export interface QuoteSellable {
  rowId: string;
  /** The row's name and description: the player's words. */
  name: string;
  description: string;
  quantity: number;
  /** The most one sale takes. */
  maxQuantity: number;
  kind: GearKind;
  /** The base item it is, as the catalog names it. */
  baseName: string;
  hp: number | null;
  maxHp: number | null;
  unit: number;
  unitText: string;
  request: Omit<Extract<ShopAction, { action: "sell" }>, "quantity" | "expected">;
}

export interface OpenShopQuote {
  /** The shop's size as the campaign stores it. */
  size: string;
  purse: Purse;
  purseText: string;
  /** How Worthiness changes a purchase or a repair, in percent: negative is cheaper. */
  percent: number;
  /** A catalog size's merchant for the visit, or null. */
  merchant: ShopMerchant | null;
  /**
   * A catalog size: the character's haggle in the visit (the roll without
   * the DC, and the percent it puts on purchases), or null when it has not
   * haggled yet and may. Always null for the custom shop, which takes none.
   */
  haggle: ShopHaggle | null;
  /** Whether the character may haggle now: a catalog size, not yet in this visit. */
  canHaggle: boolean;
  offers: QuoteOffer[];
  repairs: QuoteRepair[];
  /** All the repairs at once, or null when nothing needs one. */
  repairAll: { price: number; priceText: string } | null;
  sellable: QuoteSellable[];
}

/** The most of a DM item's description a quote's detail carries. */
const DETAIL_DESCRIPTION_MAX = 300;

/** What the DM wrote about a piece of equipment, in one line: its type, stats, bonuses and description. */
export function dmEquipmentDetail(eq: StashEquipment): string {
  const words = (v: string | undefined) => (v ?? "").trim();
  const hp = eq.maxHp !== undefined ? `HP ${eq.hp ?? eq.maxHp}/${eq.maxHp}` : eq.hp !== undefined ? `HP ${eq.hp}` : "";
  const bonuses = (eq.bonuses ?? []).filter((b) => b.stat && b.value).map((b) => `${b.value > 0 ? "+" : ""}${b.value} ${b.stat}`);
  const parts = [
    eq.type,
    eq.rarity && eq.rarity !== "common" ? eq.rarity : "",
    words(eq.bodypart),
    words(eq.wearSlot),
    words(eq.damage) ? `damage ${words(eq.damage)}` : "",
    words(eq.atkBonus) ? `ATK ${words(eq.atkBonus)}` : "",
    words(eq.range) ? `range ${words(eq.range)}` : "",
    eq.ac !== undefined ? `AC ${eq.ac}` : "",
    hp,
    ...bonuses,
    words(eq.specialEffect),
  ].filter(Boolean);
  const description = words(eq.description);
  const cut = description.length > DETAIL_DESCRIPTION_MAX ? `${description.slice(0, DETAIL_DESCRIPTION_MAX)}…` : description;
  return `${parts.join(", ")}${cut ? `: ${cut}` : ""}`;
}

/** What the custom shop and the repair of the DM's items read from the stash. */
export interface QuoteDmStash {
  /** The custom shop's items (loadDmShopItems); none for a catalog size. */
  items?: readonly ShopDmOffer[];
  /** The character's held DM items with a price (loadDmShopSources), for their repair. */
  sources?: readonly ShopDmSource[];
}

/** A catalog size's visit as the quote reads it: the stored stock rows, the merchant and the character's haggle. */
export interface QuoteVisit {
  rows: readonly StockRow[];
  merchant: ShopMerchant | null;
  haggle: ShopHaggle | null;
}

/** A catalog size's stocked offers for this character (its class's potions), at the visit's price after Worthiness and its haggle. */
function catalogQuoteOffers(data: CharacterData, size: CatalogSize, shop: ShopRules, visit: QuoteVisit): QuoteCatalogOffer[] {
  const haggle = visit.haggle?.percent ?? 0;
  return stockOffers(visit.rows, size, shop, data.class).map((o): QuoteCatalogOffer => {
    const unit = stockUnitPrice(o, data, shop, haggle);
    const room = offerRoom(o, data);
    return {
      dm: false,
      key: `${o.kind}:${o.group}:${o.name}`,
      kind: o.kind,
      name: o.name,
      label: offerLabel(o, "en"),
      group: o.group,
      groupLabel: groupLabel(o, "en"),
      detail: o.detail,
      unit,
      unitText: formatPrice(unit, shop),
      listBase: o.listBase,
      base: o.base,
      catalogBase: o.catalogBase,
      stock: o.stock,
      soldOut: o.soldOut,
      deal: o.deal,
      room,
      maxQuantity: Math.max(0, Math.min(SHOP_QUANTITY_MAX, room ?? SHOP_QUANTITY_MAX, o.stock)),
      takesQuantity: true,
      request: { action: "buy", kind: o.kind, name: o.name, group: o.group },
    };
  });
}

/** The custom shop's offers for this character: price after Worthiness, stock, and whether it holds one already. */
function dmQuoteOffers(data: CharacterData, items: readonly ShopDmOffer[], shop: ShopRules): QuoteDmOffer[] {
  return dmOffers(items, shop).map((o): QuoteDmOffer => {
    const unit = dmBuyPrice(o, data, shop);
    const held = holdsEntry(data, "equipment", { stashId: o.stashId, name: o.name });
    return {
      dm: true,
      key: `dm:${o.stashId}`,
      kind: "equipment",
      stashId: o.stashId,
      name: o.name,
      label: o.name,
      group: o.equipment.type,
      groupLabel: null,
      detail: dmEquipmentDetail(o.equipment),
      unit,
      unitText: formatPrice(unit, shop),
      stock: o.stock,
      soldOut: o.soldOut,
      held,
      room: null,
      maxQuantity: o.soldOut || held ? 0 : 1,
      takesQuantity: false,
      request: { action: "buyDm", stashId: o.stashId, name: buyDmName(o.name) },
      equipment: o.equipment,
    };
  });
}

/**
 * The quote of an open shop of `size` for a character with `data` (its
 * stored data, as the endpoint reads it under the lock). `startingLocked`:
 * its starting gear stays with it (startingGearLocked), so the shop does not
 * buy it. `dm`: what the stash holds for the custom shop and for repairing
 * the DM's items. A catalog size sells its catalog, the custom shop the DM's
 * items; any open shop repairs and buys back. `visit`: a catalog size's
 * stored stock, merchant and the character's haggle (without it the shop
 * has nothing on its shelf).
 */
export function shopQuote(
  data: CharacterData,
  size: string,
  shop: ShopRules,
  startingLocked: boolean,
  dm: QuoteDmStash = {},
  visit: QuoteVisit = { rows: [], merchant: null, haggle: null },
): OpenShopQuote {
  const purse: Purse = { gold: data.gold, silver: data.silver, copper: data.copper };
  const percent = characterPercent(data, shop);
  const catalog = isCatalogSize(size);
  const head = {
    size,
    purse,
    purseText: formatPrice(purseValue(purse, shop), shop),
    percent,
    merchant: catalog ? visit.merchant : null,
    haggle: catalog ? visit.haggle : null,
    canHaggle: catalog && !visit.haggle,
  };

  const offers: QuoteOffer[] = isCatalogSize(size) ? catalogQuoteOffers(data, size, shop, visit) : size === "custom" ? dmQuoteOffers(data, dm.items ?? [], shop) : [];

  const fixes = repairs(data, shop, dm.sources ?? []).map((r): QuoteRepair => ({ ...r, dm: dmRepairSlotId(r.slot) !== null, priceText: formatPrice(r.price, shop) }));
  const total = fixes.reduce((sum, r) => sum + r.price, 0);

  const sellable = sellableRows(data, shop, startingLocked).map(
    (row): QuoteSellable => ({
      rowId: row.rowId,
      name: row.label,
      description: row.description,
      quantity: row.quantity,
      maxQuantity: Math.min(SHOP_QUANTITY_MAX, row.quantity),
      kind: row.quote.kind,
      baseName: row.quote.name,
      hp: row.quote.hp,
      maxHp: row.quote.maxHp,
      unit: row.quote.unit,
      unitText: formatPrice(row.quote.unit, shop),
      request: { action: "sell", rowId: row.rowId },
    }),
  );

  return {
    ...head,
    offers,
    repairs: fixes,
    repairAll: fixes.length > 0 ? { price: total, priceText: formatPrice(total, shop) } : null,
    sellable,
  };
}
