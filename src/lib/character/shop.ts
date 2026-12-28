// The DM's shop, as it touches a character: what a shop of a size
// sells to it, what a purchase or a repair changes in its data, and what
// that costs. Pure: the page shows these prices, and the shop endpoint
// (lib/db/queries/shop.ts) computes them again under the character's lock and
// charges only what the page showed.

import type { CharacterData, InventoryItem } from "@/lib/schemas/character";
import { SHIELD_SLOT, dmRepairSlotId, type CatalogSize, type GearKind, type ShopDmSource, type ShopHaggle, type ShopKind, type ShopStockOffer } from "@/lib/schemas/shop";
import type { ShopRules } from "@/systems/types";
import { WEAPONS, AMMUNITION } from "@/lib/domain/weapons";
import { ARMOR, SHIELDS } from "@/lib/domain/armor";
import { getPotions, potionCap, potionForClass, potionViolation, type PotionViolation } from "@/lib/domain/potions";
import { parsePrice, repairPercent, repairPrice, sellPercent, sellPrice, soldIn, unitPrice, worthinessPercent } from "@/lib/domain/shop";
import { addToPack } from "@/lib/character/pack";
import { isRow, rowsOf } from "@/lib/character/raw-data";
import { dmRepairs } from "@/lib/character/shop-dm";

/** One thing a shop sells: its kind and name (a potion's id), the list it shows in, and its price before Worthiness. */
export interface ShopOffer {
  kind: ShopKind;
  name: string;
  /** The weapon's category or the armor's body part; the kind for the rest. */
  group: string;
  base: number;
  /** A short line of its stats. */
  detail: string;
}

/** Between the parts of an offer's `detail`. */
export const DETAIL_SEPARATOR = " · ";
const joined = (...parts: (string | number | null | undefined)[]): string =>
  parts.filter((p) => p !== null && p !== undefined && String(p).trim() !== "").join(DETAIL_SEPARATOR);

/**
 * What a shop of `size` sells to a character of class `cls`: every weapon,
 * ammunition, armor piece, shield and potion (one the class has) with a price,
 * whose tier is sold in that size, in the data's order.
 */
export function shopCatalog(size: CatalogSize, cls: string | null | undefined, shop: ShopRules): ShopOffer[] {
  const out: ShopOffer[] = [];
  const add = (offer: Omit<ShopOffer, "base">, cost: string | undefined, tier: Parameters<typeof soldIn>[0]): void => {
    const base = parsePrice(cost, shop);
    if (base !== null && soldIn(tier, size)) out.push({ ...offer, base });
  };
  for (const w of WEAPONS) add({ kind: "weapon", name: w.name, group: w.type, detail: joined(w.damage, w.subtype, w.range) }, w.cost, w.shop);
  for (const a of AMMUNITION) add({ kind: "ammunition", name: a.name, group: "ammunition", detail: "" }, a.cost, a.shop);
  for (const a of ARMOR) add({ kind: "armor", name: a.name, group: a.bodypart, detail: joined(`AC +${a.ac}`, `HP ${a.hp}`, a.type) }, a.cost, a.shop);
  for (const s of SHIELDS) add({ kind: "shield", name: s.name, group: "shield", detail: joined(`Block ${s.ac}`, `HP ${s.hp}`, s.damage) }, s.cost, s.shop);
  for (const p of getPotions()) {
    if (potionForClass(p, cls)) add({ kind: "potion", name: p.id, group: "potion", detail: "" }, p.cost, p.shop);
  }
  return out;
}

/**
 * What a visit to a shop of `size` can have on its shelf, for every class:
 * the weapons, ammunition, armor and shields with a price whose tier is sold
 * in that size, and every potion with a price that is sold at all (a potion
 * is in every size; its class is checked when the stock is read and bought).
 */
export function stockCatalog(size: CatalogSize, shop: ShopRules): ShopOffer[] {
  const gear = shopCatalog(size, null, shop).filter((o) => o.kind !== "potion");
  const potions: ShopOffer[] = [];
  for (const p of getPotions()) {
    const base = parsePrice(p.cost, shop);
    if (base !== null && p.shop !== "never") potions.push({ kind: "potion", name: p.id, group: "potion", detail: "", base });
  }
  return [...gear, ...potions];
}

/** The key a stocked item is stored under: an armor piece's body part, or empty for the rest. */
export function stockGroup(offer: Pick<ShopOffer, "kind" | "group">): string {
  return offer.kind === "armor" ? offer.group : "";
}

/** A stored stock row as the shop reads it. */
export interface StockRow {
  kind: ShopKind;
  name: string;
  /** An armor piece's body part; empty for the rest. */
  group: string;
  listBase: number;
  base: number;
  stock: number;
  deal: boolean;
}

/**
 * The visit's stock as a page shows it: each stored row that the game's data
 * still sells in a shop of `size` (stockCatalog), with the catalog's list and
 * stats line; a row whose item is gone or has lost its price is left out.
 * With `cls`, only the potions that class has. The day's find comes first,
 * then the rows in their stored order.
 */
export function stockOffers(rows: readonly StockRow[], size: CatalogSize, shop: ShopRules, cls?: string | null): ShopStockOffer[] {
  const catalog = new Map(stockCatalog(size, shop).map((o) => [`${o.kind}:${stockGroup(o)}:${o.name}`, o]));
  const potions = new Map(getPotions().map((p) => [p.id, p]));
  const out: ShopStockOffer[] = [];
  for (const row of rows) {
    const offer = catalog.get(`${row.kind}:${row.group}:${row.name}`);
    if (!offer) continue;
    const potion = row.kind === "potion" ? potions.get(row.name) : undefined;
    if (cls !== undefined && potion && !potionForClass(potion, cls)) continue;
    out.push({
      kind: row.kind,
      name: row.name,
      group: offer.group,
      detail: offer.detail,
      listBase: row.listBase,
      catalogBase: offer.base,
      base: row.base,
      stock: row.stock,
      soldOut: row.stock <= 0,
      deal: row.deal,
    });
  }
  return [...out.filter((o) => o.deal), ...out.filter((o) => !o.deal)];
}

/**
 * The least one of a stocked item costs, whatever its roll, the day's find,
 * Worthiness and a haggle: what the shop pays for one in full condition at
 * the best Worthiness (sellQuote's price), so buying and selling again never
 * makes money. A sale prices from the game data's price now, so the floor
 * counts the higher of that and the list price the stock was rolled at.
 * Nothing for potions and ammunition, which the shop does not buy back.
 */
export function stockFloor(offer: Pick<ShopStockOffer, "kind" | "listBase" | "catalogBase">, shop: ShopRules): number {
  if (offer.kind === "potion" || offer.kind === "ammunition") return 0;
  const list = Math.max(offer.listBase, offer.catalogBase);
  return Math.min(sellPrice(list, sellPercent(shop), 0, null, null), unitPrice(list, -shop.discountPercent));
}

/** The percent a character's haggle in the visit puts on its purchases (negative is cheaper); 0 without one. */
export function hagglePercent(haggles: readonly ShopHaggle[] | undefined, characterId: number): number {
  return haggles?.find((h) => h.characterId === characterId)?.percent ?? 0;
}

/**
 * One of a stocked item for this character: its visit price after
 * Worthiness and the visit's haggle, counted as one change in percent and
 * rounded up once, never below the item's floor (stockFloor). The page, the
 * quote and the shop endpoint all price a purchase here.
 */
export function stockUnitPrice(offer: Pick<ShopStockOffer, "kind" | "listBase" | "catalogBase" | "base">, data: CharacterData, shop: ShopRules, haggle: number): number {
  return Math.max(stockFloor(offer, shop), unitPrice(offer.base, characterPercent(data, shop) + haggle));
}

/** The offer of that kind and name (and list, when given) in a shop of `size`, or null when it does not sell it to this class. */
export function findOffer(
  kind: ShopKind,
  name: string,
  size: CatalogSize,
  cls: string | null | undefined,
  shop: ShopRules,
  group?: string,
): ShopOffer | null {
  return shopCatalog(size, cls, shop).find((o) => o.kind === kind && o.name === name && (group === undefined || o.group === group)) ?? null;
}

/** The price change Worthiness gives this character, in percent. */
export function characterPercent(data: CharacterData, shop: ShopRules): number {
  return worthinessPercent(data.worthiness, shop);
}

/** What `quantity` of the offer costs this character. */
export function buyPrice(offer: ShopOffer, quantity: number, data: CharacterData, shop: ShopRules): number {
  return unitPrice(offer.base, characterPercent(data, shop)) * quantity;
}

/**
 * How many more of a potion offer the character can carry (its cap, potionCap,
 * less what it holds, never below 0), so the page offers no purchase the
 * server refuses (planBuy). Null for gear, which has no cap here.
 */
export function offerRoom(offer: ShopOffer, data: CharacterData): number | null {
  if (offer.kind !== "potion") return null;
  const cap = potionCap(getPotions().find((p) => p.id === offer.name));
  return Math.max(0, cap - (data.potions[offer.name] ?? 0));
}

export type BuyPlan = { ok: true; patch: Record<string, unknown> } | { ok: false; refused: PotionViolation };

/**
 * The data patch a purchase makes. Gear lands in the pack as rows that know
 * what they are, ammunition as a plain pack row, a potion as its count, which
 * may not go above the potion's cap. Gear joins a row of the same thing even
 * when the player has written a description on it, and the row keeps it. The
 * pack is rewritten from `rawPack`, the stored list: every row keeps all it
 * has, and a row the purchase joins changes only its quantity.
 */
export function planBuy(data: CharacterData, rawPack: unknown, offer: ShopOffer, quantity: number): BuyPlan {
  if (offer.kind === "potion") {
    const next = (data.potions[offer.name] ?? 0) + quantity;
    // The same check as a save: the cap (a potion without one, max 0, still
    // stops at what a count can hold) and the class. The catalog already
    // leaves out a potion the class does not have; should one get here, it
    // is refused as a save refuses it.
    const refused = potionViolation({ [offer.name]: next }, data.potions, getPotions(), data.class);
    if (refused) return { ok: false, refused };
    return { ok: true, patch: { potions: { ...data.potions, [offer.name]: next } } };
  }
  const item: InventoryItem =
    offer.kind === "ammunition"
      ? { name: offer.name, description: "", quantity }
      : offer.kind === "armor"
        ? { name: offer.name, description: "", quantity, ref: { kind: "armor", name: offer.name, bodypart: offer.group } }
        : { name: offer.name, description: "", quantity, ref: { kind: offer.kind, name: offer.name } };
  return { ok: true, patch: { inventory: addToPack(rowsOf({ inventory: rawPack }, "inventory"), item, quantity, { anyDescription: true }) } };
}

/** A worn piece the shop can repair: its slot (a body part, or "shield"), name, HP and price. */
export interface Repair {
  slot: string;
  name: string;
  hp: number;
  maxHp: number;
  price: number;
}

/** The base armor piece or shield a worn row is, or undefined for the DM's equipment and anything else. */
export function baseGearCost(kind: Exclude<GearKind, "weapon">, row: { name: string; stashId?: number; bodypart?: string }): string | undefined {
  if (row.stashId !== undefined) return undefined;
  if (kind === "shield") return SHIELDS.find((s) => s.name === row.name)?.cost;
  return ARMOR.find((a) => a.name === row.name && a.bodypart === row.bodypart)?.cost;
}

/**
 * The worn base armor pieces and shield that have lost HP and have a price,
 * with what restoring them costs this character (the rules' repair share of
 * the price, repairPercent), and then the held DM items with HP that have a
 * price in the stash (`sources`, dmRepairs).
 */
export function repairs(data: CharacterData, shop: ShopRules, sources: readonly ShopDmSource[] = []): Repair[] {
  const percent = characterPercent(data, shop);
  const share = repairPercent(shop);
  const out: Repair[] = [];
  const consider = (slot: string, row: { name: string; hp: number; maxHp: number }, cost: string | undefined): void => {
    const base = parsePrice(cost, shop);
    if (base === null || row.maxHp <= 0 || row.hp >= row.maxHp) return;
    const price = repairPrice(base, percent, row.hp, row.maxHp, share);
    if (price > 0) out.push({ slot, name: row.name, hp: Math.max(0, row.hp), maxHp: row.maxHp, price });
  };
  for (const a of data.equippedArmor) consider(a.bodypart, a, baseGearCost("armor", a));
  if (data.equippedShield) consider(SHIELD_SLOT, data.equippedShield, baseGearCost("shield", data.equippedShield));
  return [...out, ...dmRepairs(data, sources, shop)];
}

/**
 * The repairs of these slots, their total and the data patch that makes the
 * pieces whole; null when none of them needs one. A DM item's worn copy gets
 * its full HP, and so does its row in the DM equipment list, rewritten from
 * `rawHeld` (the stored list) so that every row keeps all it has.
 */
export function planRepair(
  data: CharacterData,
  slots: readonly string[],
  shop: ShopRules,
  sources: readonly ShopDmSource[] = [],
  rawHeld?: unknown,
): { repaired: Repair[]; total: number; patch: Record<string, unknown> } | null {
  const wanted = new Set(slots);
  const repaired = repairs(data, shop, sources).filter((r) => wanted.has(r.slot));
  if (repaired.length === 0) return null;
  const fixed = new Set(repaired.map((r) => r.slot));
  const dmFixed = new Set(repaired.map((r) => dmRepairSlotId(r.slot)).filter((id): id is number => id !== null));
  const baseArmor = repaired.some((r) => r.slot !== SHIELD_SLOT && dmRepairSlotId(r.slot) === null);
  const dmArmor = data.equippedArmor.some((a) => a.stashId !== undefined && dmFixed.has(a.stashId));
  const patch: Record<string, unknown> = {};
  if (baseArmor || dmArmor) {
    patch.equippedArmor = data.equippedArmor.map((a) => {
      const base = a.stashId === undefined && fixed.has(a.bodypart);
      const dm = a.stashId !== undefined && dmFixed.has(a.stashId);
      return base || dm ? { ...a, hp: a.maxHp } : a;
    });
  }
  const shield = data.equippedShield;
  if (shield && ((shield.stashId === undefined && fixed.has(SHIELD_SLOT)) || (shield.stashId !== undefined && dmFixed.has(shield.stashId)))) {
    patch.equippedShield = { ...shield, hp: shield.maxHp };
  }
  if (dmFixed.size > 0) {
    const full = new Map(sources.map((s) => [s.stashId, s.maxHp]));
    const held: unknown[] = Array.isArray(rawHeld) ? rawHeld : data.dmEquipment;
    patch.dmEquipment = held.map((row) => {
      if (!isRow(row) || typeof row.stashId !== "number" || !dmFixed.has(row.stashId)) return row;
      const hp = full.get(row.stashId) ?? (typeof row.maxHp === "number" ? row.maxHp : null);
      return hp === null ? row : { ...row, hp };
    });
  }
  return { repaired, total: repaired.reduce((sum, r) => sum + r.price, 0), patch };
}
