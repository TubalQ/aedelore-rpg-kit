"use client";

import { useMemo, useState } from "react";
import type { CharacterData } from "@/lib/schemas/character";
import { buyDmName, type ShopAction, type ShopDmOffer } from "@/lib/schemas/shop";
import type { ShopRules } from "@/systems/types";
import { dmBuyPrice, dmOffers } from "@/lib/character/shop-dm";
import { holdsEntry } from "@/lib/stash/holdings";
import { useT } from "@/lib/i18n";
import { ShopBuyDmRow } from "./shop-buy-dm-row";

interface ShopBuyDmProps {
  items: readonly ShopDmOffer[];
  data: CharacterData;
  shop: ShopRules;
  /** The purse's worth in copper. */
  wealth: number;
  busy: boolean;
  onBuy: (body: ShopAction, done: string) => Promise<boolean>;
}

/**
 * The custom shop's Buy tab: the DM equipment the DM ticked, each with its
 * price for this character and how many are left. One of each per
 * character; a row opens to show the item and buy it.
 */
export function ShopBuyDm({ items, data, shop, wealth, busy, onBuy }: ShopBuyDmProps) {
  const { t } = useT();
  const [picked, setPicked] = useState<number | null>(null);
  const offers = useMemo(() => dmOffers(items, shop), [items, shop]);

  return (
    <div className="space-y-3">
      <p className="text-xs text-text-muted">{t("shop.customHint")}</p>
      {offers.length === 0 ? (
        <p className="text-sm text-text-faint">{t("shop.customNothing")}</p>
      ) : (
        <div className="space-y-1">
          {offers.map((o) => {
            const price = dmBuyPrice(o, data, shop);
            return (
              <ShopBuyDmRow
                key={o.stashId}
                offer={o}
                price={price}
                held={holdsEntry(data, "equipment", { stashId: o.stashId, name: o.name })}
                wealth={wealth}
                shop={shop}
                open={picked === o.stashId}
                busy={busy}
                onOpen={() => setPicked(picked === o.stashId ? null : o.stashId)}
                onBuy={async () => {
                  const done = t("shop.boughtDm", { item: o.name });
                  if (await onBuy({ action: "buyDm", stashId: o.stashId, name: buyDmName(o.name), expected: price }, done)) setPicked(null);
                }}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
