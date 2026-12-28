"use client";

import { useState } from "react";
import { Minus, Plus } from "lucide-react";
import { SHOP_QUANTITY_MAX } from "@/lib/schemas/shop";
import type { ShopRules } from "@/systems/types";
import type { SellableRow } from "@/lib/character/shop-sell";
import { formatPrice } from "@/lib/domain/shop";
import { useT } from "@/lib/i18n";

interface ShopSellRowProps {
  row: SellableRow;
  shop: ShopRules;
  open: boolean;
  busy: boolean;
  onOpen: () => void;
  onSell: (quantity: number, total: number) => void;
}

/**
 * One pack row the shop buys, with its condition and what the shop
 * pays for one; open, how many of the stack to sell and what that pays.
 */
export function ShopSellRow({ row, shop, open, busy, onOpen, onSell }: ShopSellRowProps) {
  const { t } = useT();
  const [picked, setQuantity] = useState(1);
  const most = Math.min(SHOP_QUANTITY_MAX, row.quantity);
  const quantity = Math.max(1, Math.min(picked, most));
  const { unit, hp, maxHp } = row.quote;
  const total = unit * quantity;
  const facts = [
    hp !== null && maxHp !== null ? t("shop.repairLine", { hp, max: maxHp }) : null,
    row.quantity > 1 ? t("shop.sellHave", { count: row.quantity }) : null,
  ].filter((f): f is string => f !== null);

  return (
    <div className="rounded border border-border/50 bg-bg-base">
      <button type="button" onClick={onOpen} aria-expanded={open} className="flex w-full items-center gap-2 px-2.5 py-2 text-left">
        <span className="min-w-0 flex-1">
          <span className="block text-sm text-text-base">{row.label}</span>
          {row.description && <span className="block truncate text-xs text-text-faint">{row.description}</span>}
          {facts.length > 0 && <span className="block font-mono text-xs text-text-faint">{facts.join(" · ")}</span>}
        </span>
        <span className="shrink-0 font-mono text-xs text-accent-gold">{t("shop.sellEach", { price: formatPrice(unit, shop) })}</span>
      </button>
      {open && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border/40 px-2.5 py-2">
          <span className="text-xs text-text-muted">{t("shop.quantity")}</span>
          <button type="button" onClick={() => setQuantity(Math.max(1, quantity - 1))} disabled={quantity <= 1} aria-label={`${t("common.decrease")} ${row.label}`} className="cs-step cs-mini-step disabled:opacity-30">
            <Minus size={12} />
          </button>
          <span className="cs-num min-w-7 text-center text-sm text-text-base">{quantity}</span>
          <button type="button" onClick={() => setQuantity(Math.min(most, quantity + 1))} disabled={quantity >= most} aria-label={`${t("common.increase")} ${row.label}`} className="cs-step cs-mini-step disabled:opacity-30">
            <Plus size={12} />
          </button>
          <button
            type="button"
            onClick={() => onSell(quantity, total)}
            disabled={busy}
            className="ml-auto inline-flex min-h-9 items-center rounded border border-accent-gold/40 bg-accent-gold/10 px-3 text-xs text-accent-gold hover:bg-accent-gold/20 disabled:opacity-50"
          >
            {t("shop.sellFor", { price: formatPrice(total, shop) })}
          </button>
        </div>
      )}
    </div>
  );
}
