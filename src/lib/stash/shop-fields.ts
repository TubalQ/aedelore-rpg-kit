// The DM's form for a piece of DM equipment's place in the custom shop: what
// it sends.

import { SHOP_STOCK_MAX, type StashShop, type StashShopInput } from "@/lib/schemas/shop";

/** The form as typed: the price text, the stock text and the tick. */
export type StashShopDraft = { price: string; stock: string; included: boolean };

/** The form for what is stored. */
export const stashShopDraft = (s: StashShop): StashShopDraft => ({ price: s.price ?? "", stock: String(s.stock), included: s.included });

/** A typed stock as a number, or null when it is no whole number 0 to SHOP_STOCK_MAX. */
export function parseShopStock(text: string): number | null {
  const stock = Number(text);
  if (text.trim() === "" || !Number.isInteger(stock) || stock < 0 || stock > SHOP_STOCK_MAX) return null;
  return stock;
}

/**
 * What the request sends: only the fields the DM touched, and of those only
 * the ones that differ from what is stored now, so a stock that a purchase
 * lowered while the form was open is written over only when the DM typed a
 * stock. Null when a typed stock is no whole number 0 to SHOP_STOCK_MAX. A
 * cleared price unticks the item in the same request.
 */
export function stashShopChanges(touched: Partial<StashShopDraft>, stored: StashShop): StashShopInput | null {
  const out: StashShopInput = {};
  let price = stored.price;
  if (touched.price !== undefined) {
    price = touched.price.trim() === "" ? null : touched.price.trim();
    if (price !== stored.price) out.price = price;
  }
  if (touched.stock !== undefined) {
    const stock = parseShopStock(touched.stock);
    if (stock === null) return null;
    if (stock !== stored.stock) out.stock = stock;
  }
  const included = price === null ? false : (touched.included ?? stored.included);
  if (included !== stored.included) out.included = included;
  return out;
}
