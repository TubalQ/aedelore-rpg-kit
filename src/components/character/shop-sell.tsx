"use client";

import { useState } from "react";
import type { CharacterData } from "@/lib/schemas/character";
import type { ShopAction } from "@/lib/schemas/shop";
import type { ShopRules } from "@/systems/types";
import { sellableRows, type SellableRow } from "@/lib/character/shop-sell";
import { formatPrice, sellPercent, sellReduction, worthinessPercent } from "@/lib/domain/shop";
import { useT } from "@/lib/i18n";
import { ShopSellRow } from "./shop-sell-row";

interface ShopSellProps {
  data: CharacterData;
  shop: ShopRules;
  /** The character's starting gear stays with it (startingGearLocked): it is not offered. */
  startingLocked: boolean;
  busy: boolean;
  onSell: (body: ShopAction, done: string) => Promise<boolean>;
}

const keyOf = (row: SellableRow): string => row.rowId;

/**
 * What the shop buys from this character's pack, at its price, with a
 * short note on what it does not buy; a row opens to pick how many to sell.
 * The server pays the price shown or refuses.
 */
export function ShopSell({ data, shop, startingLocked, busy, onSell }: ShopSellProps) {
  const { t } = useT();
  const [picked, setPicked] = useState<string | null>(null);
  const rows = sellableRows(data, shop, startingLocked);
  const reduction = sellReduction(data.worthiness, shop);
  // The discount of a high Worthiness is for buying and repairing only.
  const noBonus = worthinessPercent(data.worthiness, shop) < 0;

  async function sell(row: SellableRow, quantity: number, total: number): Promise<void> {
    const done = t("shop.sold", { count: quantity, item: row.label, price: formatPrice(total, shop) });
    if (await onSell({ action: "sell", rowId: row.rowId, quantity, expected: total }, done)) setPicked(null);
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-text-muted">{t("shop.sellHint", { percent: sellPercent(shop) })}</p>
      {reduction > 0 && <p className="text-xs text-accent-red">{t("shop.sellWorthiness", { percent: reduction })}</p>}
      {noBonus && <p className="text-xs text-text-muted">{t("shop.sellNoBonus")}</p>}
      {rows.length === 0 ? (
        <p className="text-sm text-text-faint">{t("shop.sellNone")}</p>
      ) : (
        <div className="space-y-1">
          {rows.map((row) => (
            <ShopSellRow
              key={keyOf(row)}
              row={row}
              shop={shop}
              open={picked === keyOf(row)}
              busy={busy}
              onOpen={() => setPicked(picked === keyOf(row) ? null : keyOf(row))}
              onSell={(quantity, total) => void sell(row, quantity, total)}
            />
          ))}
        </div>
      )}
      <p className="text-xs text-text-faint">{t("shop.sellCannot")}</p>
    </div>
  );
}
