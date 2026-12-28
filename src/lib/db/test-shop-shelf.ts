import { eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { campaigns, campaignShopStock } from "@/lib/db/schema";
import { SHOP_STOCK_MAX, type CatalogSize } from "@/lib/schemas/shop";
import { getRules } from "@/lib/domain/rules";
import { shopRules } from "@/lib/domain/shop";
import { stockCatalog, stockGroup } from "@/lib/character/shop";
import { dmSetShop } from "@/lib/db/queries/shop";
import type { RandomInt } from "@/lib/character/shop-stock";

// For the database tests (*.db.test.ts) of the shop: a visit whose shelf
// holds the size's whole catalog at the catalog's price, SHOP_STOCK_MAX of
// each and no find, so a test of a purchase, a repair or a sale prices it as
// the catalog does. The visit is opened as the DM opens it (dmSetShop), and
// its rolled stock is then replaced.

/** Always the lowest number: a roll a test can repeat. */
export const LOWEST: RandomInt = (min) => min;

/** Opens a shop of `size` as the DM and puts the size's whole catalog on its shelf. */
export async function openFullShelf(campaignId: number, dmUserId: string, size: CatalogSize): Promise<void> {
  const shop = shopRules(getRules());
  if (!shop) throw new Error("the game has no shop rules");
  await dmSetShop(campaignId, dmUserId, { action: "open", size }, LOWEST);
  const [row] = await db.select({ visit: campaigns.shopVisit }).from(campaigns).where(eq(campaigns.id, campaignId));
  if (!row) throw new Error(`no campaign ${campaignId}`);
  await db.delete(campaignShopStock).where(eq(campaignShopStock.campaignId, campaignId));
  const rows = stockCatalog(size, shop).map((o, i) => ({
    campaignId,
    visit: row.visit,
    kind: o.kind,
    name: o.name,
    itemGroup: stockGroup(o),
    listBase: o.base,
    base: o.base,
    stock: SHOP_STOCK_MAX,
    sortOrder: i,
  }));
  if (rows.length > 0) await db.insert(campaignShopStock).values(rows);
}
