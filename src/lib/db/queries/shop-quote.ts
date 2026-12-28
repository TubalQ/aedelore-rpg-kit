import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { campaigns, characters } from "@/lib/db/schema";
import { CodedHttpError } from "@/lib/api/http-error";
import { CharacterDataSchema } from "@/lib/schemas/character";
import { getRules } from "@/lib/domain/rules";
import { isCatalogSize, shopRules } from "@/lib/domain/shop";
import { dataOf } from "@/lib/character/raw-data";
import { startingGearLocked } from "@/lib/character/starting-gear";
import { heldStashIds } from "@/lib/character/shop-dm";
import { shopQuote, type OpenShopQuote } from "@/lib/character/shop-quote";
import { loadDmShopItems, loadDmShopSources } from "@/lib/db/queries/stash";
import { loadHaggles, loadStock, merchantOf } from "@/lib/db/queries/shop";

// The shop's quote for one character (lib/character/shop-quote.ts), for its
// owner only, as a purchase is: what the open shop of its campaign sells it
// (a catalog size: the visit's stored stock at the visit's prices and the
// character's haggle; the custom shop: the DM's items it offers), repairs
// (its priced DM items too) and buys from it, at its prices. Read only and without locks, from the
// stored data and stash rows the shop endpoint reads: the purchase computes
// the price again under the locks and charges only the price the client
// sends back (shopPriceChanged otherwise).

export type ShopQuote = OpenShopQuote | { size: null };

/**
 * The quote for the user's live character `characterId`. `{ size: null }`
 * when the shop is closed or the game has no shop rules. Throws
 * CodedHttpError: 404 notFound when it is not the user's live character (the
 * campaign's DM included), 409 shopNotInCampaign outside a live campaign.
 */
export async function getShopQuote(characterId: number, userId: string): Promise<ShopQuote> {
  const [row] = await db
    .select({
      data: characters.data,
      raceClassLocked: characters.raceClassLocked,
      campaignId: campaigns.id,
      shopSize: campaigns.shopSize,
      visit: campaigns.shopVisit,
      merchantId: campaigns.shopMerchantId,
      merchantName: campaigns.shopMerchantName,
    })
    .from(characters)
    .leftJoin(campaigns, and(eq(characters.campaignId, campaigns.id), isNull(campaigns.deletedAt)))
    .where(and(eq(characters.id, characterId), eq(characters.userId, userId), isNull(characters.deletedAt)));
  if (!row) throw new CodedHttpError(404, "notFound");
  if (row.campaignId == null) throw new CodedHttpError(409, "shopNotInCampaign");
  const shop = shopRules(getRules());
  if (!shop || !row.shopSize) return { size: null };
  const raw = dataOf(row.data);
  const data = CharacterDataSchema.parse(raw);
  const campaignId = row.campaignId;
  const catalog = isCatalogSize(row.shopSize);
  const visit = row.visit ?? 0;
  const [items, sources, stock, haggles] = await Promise.all([
    row.shopSize === "custom" ? loadDmShopItems(db, campaignId) : Promise.resolve([]),
    loadDmShopSources(db, campaignId, heldStashIds(raw)),
    catalog ? loadStock(db, campaignId, visit) : Promise.resolve([]),
    catalog ? loadHaggles(db, campaignId, visit, userId, characterId) : Promise.resolve([]),
  ]);
  return shopQuote(data, row.shopSize, shop, startingGearLocked(row), { items, sources }, {
    rows: stock,
    merchant: merchantOf(shop, row.merchantId ?? null, row.merchantName ?? null),
    haggle: haggles[0] ?? null,
  });
}
