"use client";

import type { ShopDmOffer } from "@/lib/schemas/shop";
import type { ShopRules } from "@/systems/types";
import { formatPrice } from "@/lib/domain/shop";
import { dmOffers } from "@/lib/character/shop-dm";
import { useT } from "@/lib/i18n";

/**
 * What the open custom shop offers, for the DM: each ticked piece of DM
 * equipment with its price and how many are left, or a line on how to add
 * items when nothing is ticked. Read-only: the price, stock and tick are set
 * on the item in the stash.
 */
export function DmShopCustomList({ items, shop }: { items: readonly ShopDmOffer[]; shop: ShopRules }) {
  const { t } = useT();
  const offers = dmOffers(items, shop);
  if (offers.length === 0) return <p className="text-xs text-text-faint">{t("campaign.shopCustomEmpty")}</p>;
  return (
    <ul className="space-y-1 text-sm">
      {offers.map((o) => (
        <li key={o.stashId} className={o.soldOut ? "text-text-faint" : "text-text-base"}>
          {o.soldOut
            ? t("campaign.shopCustomItemSoldOut", { item: o.name, price: formatPrice(o.base, shop) })
            : t("campaign.shopCustomItem", { item: o.name, price: formatPrice(o.base, shop), count: o.stock })}
        </li>
      ))}
    </ul>
  );
}
