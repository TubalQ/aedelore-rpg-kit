// The DM's shop: prices, Worthiness, and paying with three coins, and
// what the shop pays for a sale. The
// rules are game data (the rules kind's `shop` block). Every price here is in
// the smallest coin, copper; the purse is gold, silver and copper, each
// counted on its own, and only the shop changes one into another.

import type { RulesDefinition, ShopMerchantData, ShopRange, ShopRules } from "@/systems/types";
import { CATALOG_SIZES, type CatalogSize, type ShopTier } from "@/lib/schemas/shop";

export { CATALOG_SIZES, SHOP_SIZES, SHOP_TIERS, type CatalogSize, type ShopSize, type ShopTier } from "@/lib/schemas/shop";

/** The three coins of a purse, highest first. */
export const COINS = ["gold", "silver", "copper"] as const;
export type Coin = (typeof COINS)[number];
export type Purse = Readonly<Record<Coin, number>>;

/** The game's shop rules, or null when the game has none (no shop opens). */
export function shopRules(rules: RulesDefinition): ShopRules | null {
  return rules.shop ?? null;
}

/** One coin's worth in copper. */
export function coinValue(coin: Coin, shop: ShopRules): number {
  if (coin === "copper") return 1;
  if (coin === "silver") return shop.copperPerSilver;
  return shop.silverPerGold * shop.copperPerSilver;
}

/** What a purse is worth in copper. */
export function purseValue(purse: Purse, shop: ShopRules): number {
  return COINS.reduce((sum, coin) => sum + purse[coin] * coinValue(coin, shop), 0);
}

// The words a price may use for each coin, as the wiki writes them ("10 gp")
// and as the example system does ("1 gold").
const UNITS: Readonly<Record<string, Coin>> = {
  gp: "gold",
  gold: "gold",
  sp: "silver",
  silver: "silver",
  cp: "copper",
  copper: "copper",
};

/**
 * A price as the data writes it ("10 gp", "5 sp", "1 gp 5 sp", "1 gold") in
 * copper, or null when it is empty or not a price (the item is then not sold).
 */
export function parsePrice(cost: string | undefined, shop: ShopRules): number | null {
  const text = cost?.trim().toLowerCase() ?? "";
  if (!text) return null;
  const part = /^(\d{1,9})\s*([a-z]+)\s*/;
  let rest = text;
  let total = 0;
  while (rest) {
    const m = part.exec(rest);
    const coin = m ? UNITS[m[2]] : undefined;
    if (!m || !coin) return null;
    total += Number(m[1]) * coinValue(coin, shop);
    rest = rest.slice(m[0].length);
  }
  return Number.isSafeInteger(total) ? total : null;
}

/** An amount in copper as the fewest coins: gold, silver and copper. */
export function toCoins(copper: number, shop: ShopRules): Purse {
  const gold = Math.floor(copper / coinValue("gold", shop));
  const afterGold = copper - gold * coinValue("gold", shop);
  const silver = Math.floor(afterGold / coinValue("silver", shop));
  return { gold, silver, copper: afterGold - silver * coinValue("silver", shop) };
}

/** An amount as the wiki writes prices: "1 gp 5 sp", "4 cp"; nothing is "0 cp". */
export function formatPrice(copper: number, shop: ShopRules): string {
  const coins = toCoins(copper, shop);
  const parts = [
    coins.gold ? `${coins.gold} gp` : "",
    coins.silver ? `${coins.silver} sp` : "",
    coins.copper ? `${coins.copper} cp` : "",
  ].filter(Boolean);
  return parts.length ? parts.join(" ") : "0 cp";
}

/** How Worthiness changes a price, in percent: negative is cheaper. */
export function worthinessPercent(worthiness: number, shop: ShopRules): number {
  if (worthiness >= shop.discountFrom) return -shop.discountPercent;
  if (worthiness < shop.surchargeBelow) return shop.surchargePercent;
  return 0;
}

/** `numerator / denominator` rounded up, for whole non-negative numbers. */
function ceilDiv(numerator: number, denominator: number): number {
  return Math.floor((numerator + denominator - 1) / denominator);
}

/** One item's price after Worthiness, rounded up to a whole copper. A change of more than -100 % is nothing. */
export function unitPrice(base: number, percent: number): number {
  return ceilDiv(base * Math.max(0, 100 + percent), 100);
}

/** The share of the price a repair of a fully broken item costs when the rules set none: the whole price, as before the rule. */
export const FULL_REPAIR_PERCENT = 100;

/** The rules' repair share in percent (`repairPercent`), or the whole price for rules without it. */
export function repairPercent(shop: ShopRules): number {
  return shop.repairPercent ?? FULL_REPAIR_PERCENT;
}

/**
 * A repair's price: the item's price after Worthiness times the HP lost over
 * its full HP, times the rules' repair share (`share`, in percent), rounded up
 * to a whole copper. Nothing for a whole item. Whole numbers are counted
 * exactly (BigInt), so no product of large prices loses a copper; HP stored
 * as a fraction (the schema does not insist on whole HP) is counted as a
 * number, as before the share, so it never throws.
 */
export function repairPrice(base: number, percent: number, hp: number, maxHp: number, share: number = FULL_REPAIR_PERCENT): number {
  const lost = Math.max(0, maxHp - Math.max(0, hp));
  if (!(maxHp > 0) || !(lost > 0)) return 0;
  const factors = [base, 100 + percent, lost, share];
  if (!factors.every(Number.isSafeInteger) || !Number.isSafeInteger(maxHp)) {
    const price = Math.ceil((base * (100 + percent) * lost * share) / (100 * maxHp * 100));
    return Number.isFinite(price) ? Math.max(0, price) : 0;
  }
  const numerator = factors.reduce((product, f) => product * BigInt(f), BigInt(1));
  const denominator = BigInt(100 * maxHp * 100);
  return Number((numerator + denominator - BigInt(1)) / denominator);
}

/** The share of the price the shop pays for an item in full condition when the rules set none. */
export const DEFAULT_SELL_PERCENT = 50;

/** The rules' sale share in percent (`sellPercent`), or DEFAULT_SELL_PERCENT for rules without it. */
export function sellPercent(shop: ShopRules): number {
  return shop.sellPercent ?? DEFAULT_SELL_PERCENT;
}

/**
 * How much less the shop pays a seller with this Worthiness, in percent:
 * below `surchargeBelow` it pays `surchargePercent` less (never below
 * nothing); a high Worthiness gets no bonus.
 */
export function sellReduction(worthiness: number, shop: ShopRules): number {
  return worthiness < shop.surchargeBelow ? Math.min(100, shop.surchargePercent) : 0;
}

/**
 * What the shop pays for one item: its price times the rules' sale
 * share (`share`, in percent), times its condition (the HP it has left over
 * its full HP; an item without HP, or with no full HP, is in full
 * condition), less `reduction` percent, rounded down to a whole copper.
 * Whole numbers are counted exactly (BigInt), as in repairPrice; HP stored as
 * a fraction is counted as a number, so it never throws.
 */
export function sellPrice(base: number, share: number, reduction: number, hp: number | null, maxHp: number | null): number {
  const full = maxHp !== null && maxHp > 0 ? maxHp : 1;
  const left = maxHp !== null && maxHp > 0 ? Math.min(full, Math.max(0, hp ?? full)) : 1;
  const keep = Math.max(0, 100 - reduction);
  const factors = [base, share, left, keep];
  if (!factors.every(Number.isSafeInteger) || !Number.isSafeInteger(full)) {
    const price = Math.floor((base * share * left * keep) / (100 * full * 100));
    return Number.isFinite(price) ? Math.max(0, price) : 0;
  }
  const numerator = factors.reduce((product, f) => product * BigInt(f), BigInt(1));
  return Number(numerator / BigInt(100 * full * 100));
}

// The living shop's rules when the rules set none (each key of the shop
// block, and each part of one, is optional): a row saved before them reads
// these. The game's own values are game data (rules.json, /system-admin).

/** How far each item's price varies either way, in percent. */
export const DEFAULT_PRICE_SPREAD_PERCENT = 15;
/** The percent of a size's weapons, armor and shields on the shelf in a visit. */
export const DEFAULT_SHOP_SHARE: Readonly<Record<CatalogSize, number>> = { small: 50, medium: 60, large: 75 };
/** How many of each weapon, armor piece and shield a visit has. */
export const DEFAULT_SHOP_STOCK: Readonly<Record<CatalogSize, Range>> = { small: { min: 1, max: 2 }, medium: { min: 1, max: 3 }, large: { min: 2, max: 4 } };
/** How many of each potion and ammunition a visit has. */
export const DEFAULT_POTION_STOCK: Readonly<Record<CatalogSize, Range>> = { small: { min: 2, max: 4 }, medium: { min: 3, max: 6 }, large: { min: 4, max: 8 } };
/** The day's find's discount, in percent. */
export const DEFAULT_DEAL_PERCENT: Range = { min: 25, max: 40 };
/** The haggle: the skill rolled, the DC, and the percent a success takes off and a failure puts on. */
export const DEFAULT_HAGGLE: Readonly<{ skill: string; dc: number; percent: number; failPercent: number }> = {
  skill: "Persuasion",
  dc: 12,
  percent: 10,
  failPercent: 10,
};

/** A whole-number range, both ends included. */
export type Range = Readonly<{ min: number; max: number }>;

/** The living shop's rules with every default filled in. */
export interface ShopVisitRules {
  priceSpreadPercent: number;
  share: Readonly<Record<CatalogSize, number>>;
  stock: Readonly<Record<CatalogSize, Range>>;
  potionStock: Readonly<Record<CatalogSize, Range>>;
  dealPercent: Range;
  haggle: typeof DEFAULT_HAGGLE;
  merchants: readonly ShopMerchantData[];
}

const range = (r: ShopRange | undefined, fallback: Range): Range => ({ min: r?.min ?? fallback.min, max: r?.max ?? fallback.max });
const perSize = <T>(read: (size: CatalogSize) => T): Record<CatalogSize, T> =>
  Object.fromEntries(CATALOG_SIZES.map((size) => [size, read(size)])) as Record<CatalogSize, T>;

/** The shop block's living-shop rules, each part the rules leave out read as its default. */
export function shopVisitRules(shop: ShopRules): ShopVisitRules {
  return {
    priceSpreadPercent: shop.priceSpreadPercent ?? DEFAULT_PRICE_SPREAD_PERCENT,
    share: perSize((size) => shop.share?.[size] ?? DEFAULT_SHOP_SHARE[size]),
    stock: perSize((size) => range(shop.stock?.[size], DEFAULT_SHOP_STOCK[size])),
    potionStock: perSize((size) => range(shop.potionStock?.[size], DEFAULT_POTION_STOCK[size])),
    dealPercent: range(shop.dealPercent, DEFAULT_DEAL_PERCENT),
    haggle: {
      skill: shop.haggle?.skill?.trim() || DEFAULT_HAGGLE.skill,
      dc: shop.haggle?.dc ?? DEFAULT_HAGGLE.dc,
      percent: shop.haggle?.percent ?? DEFAULT_HAGGLE.percent,
      failPercent: shop.haggle?.failPercent ?? DEFAULT_HAGGLE.failPercent,
    },
    merchants: shop.merchants ?? [],
  };
}

const TIER_RANK: Readonly<Record<CatalogSize, number>> = { small: 0, medium: 1, large: 2 };

/** Whether an item of this tier is sold in a shop of this size. An item without a tier is sold in a large one. */
export function soldIn(tier: ShopTier | undefined, size: CatalogSize): boolean {
  if (tier === "never") return false;
  const rank = isCatalogSize(tier) ? TIER_RANK[tier] : TIER_RANK.large;
  return rank <= TIER_RANK[size];
}

/** Whether a value is one of the catalog sizes. */
export function isCatalogSize(value: unknown): value is CatalogSize {
  return (CATALOG_SIZES as readonly unknown[]).includes(value);
}

/**
 * The purse after paying `price` copper, or null when it is worth less, or
 * when a coin would end above `cap` (the rules' gold.max) and cannot be
 * carried up into a higher coin. The price is paid exactly with the coins held
 * where it can be, the highest coins first, so no coin is broken without need.
 * Where it cannot, the shop takes the least it can above the price (one
 * silver or one gold more than the coins below cover) and gives the change
 * back in the fewest coins.
 */
export function pay(purse: Purse, price: number, shop: ShopRules, cap = Number.POSITIVE_INFINITY): Purse | null {
  if (price < 0 || purseValue(purse, shop) < price) return null;
  const goldValue = coinValue("gold", shop);
  const silverValue = coinValue("silver", shop);
  type Payment = { gold: number; silver: number; copper: number; over: number };
  let best: Payment | null = null;
  // The gold paid: from as much as is useful down to none. The first exact
  // payment met pays with the most gold, and nothing pays with less change.
  for (let gold = Math.min(purse.gold, Math.ceil(price / goldValue)); gold >= 0; gold--) {
    const rest = price - gold * goldValue;
    let option: Payment;
    if (rest <= 0) {
      option = { gold, silver: 0, copper: 0, over: -rest };
    } else {
      const silver = Math.min(purse.silver, Math.floor(rest / silverValue));
      const copper = rest - silver * silverValue;
      if (copper <= purse.copper) option = { gold, silver, copper, over: 0 };
      else if (silver + 1 <= purse.silver) option = { gold, silver: silver + 1, copper: 0, over: (silver + 1) * silverValue - rest };
      else continue;
    }
    if (!best || option.over < best.over) best = option;
    if (best.over === 0) break;
  }
  if (!best) return null;
  const change = toCoins(best.over, shop);
  return carryOver(
    {
      gold: purse.gold - best.gold + change.gold,
      silver: purse.silver - best.silver + change.silver,
      copper: purse.copper - best.copper + change.copper,
    },
    shop,
    cap,
  );
}

/**
 * The purse after the shop pays `amount` copper into it (a sale), or
 * null when the money cannot be carried: in the fewest coins where the purse
 * holds them (coins above `cap` carried up, as pay does with change), else
 * as much in gold as fits under the cap, then silver, and the rest in copper.
 */
export function receive(purse: Purse, amount: number, shop: ShopRules, cap = Number.POSITIVE_INFINITY): Purse | null {
  if (!Number.isSafeInteger(amount) || amount < 0) return null;
  const coins = toCoins(amount, shop);
  const plus = (paid: Purse): Purse => ({ gold: purse.gold + paid.gold, silver: purse.silver + paid.silver, copper: purse.copper + paid.copper });
  const fewest = carryOver(plus(coins), shop, cap);
  if (fewest) return fewest;
  const gold = Math.max(0, Math.min(coins.gold, cap - purse.gold));
  const afterGold = amount - gold * coinValue("gold", shop);
  const silver = Math.max(0, Math.min(Math.floor(afterGold / coinValue("silver", shop)), cap - purse.silver));
  return carryOver(plus({ gold, silver, copper: afterGold - silver * coinValue("silver", shop) }), shop, cap);
}

/** Coins above the cap carried up into the next higher coin; null when gold would still be above it, or a coin cannot be carried. */
function carryOver(purse: Purse, shop: ShopRules, cap: number): Purse | null {
  let { gold, silver, copper } = purse;
  if (copper > cap) {
    const up = Math.ceil((copper - cap) / shop.copperPerSilver);
    copper -= up * shop.copperPerSilver;
    silver += up;
  }
  if (silver > cap) {
    const up = Math.ceil((silver - cap) / shop.silverPerGold);
    silver -= up * shop.silverPerGold;
    gold += up;
  }
  return gold > cap || silver < 0 || copper < 0 ? null : { gold, silver, copper };
}
