"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Minus, Plus } from "lucide-react";
import { SHOP_QUANTITY_MAX, type ShopStockOffer } from "@/lib/schemas/shop";
import type { ShopRules } from "@/systems/types";
import { formatPrice } from "@/lib/domain/shop";
import { offerDetail } from "@/lib/character/shop-labels";
import { useT } from "@/lib/i18n";

interface ShopBuyRowProps {
  offer: ShopStockOffer;
  label: string;
  /** One's price for this character, in copper. */
  unit: number;
  /** How many more the character can carry (a potion's cap), or null when there is no cap. */
  room: number | null;
  wealth: number;
  shop: ShopRules;
  open: boolean;
  busy: boolean;
  onOpen: () => void;
  onBuy: (quantity: number, total: number) => void;
}

/** The arrow by a price: down when the visit's price is below the catalog's, up when above, none when they are equal. */
export function PriceArrow({ offer }: { offer: Pick<ShopStockOffer, "base" | "listBase"> }) {
  const { t } = useT();
  if (offer.base === offer.listBase) return null;
  const cheaper = offer.base < offer.listBase;
  const label = t(cheaper ? "shop.priceLower" : "shop.priceHigher");
  const Icon = cheaper ? ArrowDown : ArrowUp;
  return (
    <span role="img" aria-label={label} title={label} className={cheaper ? "text-accent-green" : "text-accent-red"}>
      <Icon size={12} aria-hidden="true" />
    </span>
  );
}

/**
 * One thing on the shelf, with its price, an arrow for a price above or
 * below the usual and how many are left; open, how many and the price to
 * pay, which the purse must cover. How many stops at what is left and, for a
 * potion, at its cap, as the sheet's + does; sold out, the row shows it and
 * Buy is off. The server checks the stock and the cap again.
 */
export function ShopBuyRow({ offer, label, unit, room, wealth, shop, open, busy, onOpen, onBuy }: ShopBuyRowProps) {
  const { t, locale } = useT();
  const [picked, setQuantity] = useState(1);
  const most = Math.min(SHOP_QUANTITY_MAX, room ?? SHOP_QUANTITY_MAX, offer.stock);
  const atCap = room !== null && room <= 0;
  const quantity = Math.max(1, Math.min(picked, Math.max(1, most)));
  const total = unit * quantity;
  const affordable = total <= wealth;
  const priceColor = offer.soldOut ? "text-text-faint" : unit <= wealth ? "text-accent-gold" : "text-accent-red";

  return (
    <div className="rounded border border-border/50 bg-bg-base">
      <button type="button" onClick={onOpen} aria-expanded={open} className="flex w-full items-center gap-2 px-2.5 py-2 text-left">
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-1.5 text-sm text-text-base">
            {label}
            {offer.deal && (
              <span className="rounded border border-accent-gold/50 px-1 text-[10px] uppercase tracking-wide text-accent-gold">{t("shop.deal")}</span>
            )}
          </span>
          {offer.detail && <span className="block text-xs text-text-faint">{offerDetail(offer, locale)}</span>}
          <span className={`block text-xs ${offer.soldOut ? "text-text-faint" : "text-text-muted"}`}>
            {offer.soldOut ? t("shop.soldOut") : t("shop.stockLeft", { count: offer.stock })}
          </span>
        </span>
        <span className={`inline-flex shrink-0 items-center gap-1 font-mono text-xs ${priceColor}`}>
          <PriceArrow offer={offer} />
          {formatPrice(unit, shop)}
        </span>
      </button>
      {open && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border/40 px-2.5 py-2">
          <span className="text-xs text-text-muted">{t("shop.quantity")}</span>
          <button type="button" onClick={() => setQuantity(Math.max(1, quantity - 1))} disabled={quantity <= 1} aria-label={`${t("common.decrease")} ${label}`} className="cs-step cs-mini-step disabled:opacity-30">
            <Minus size={12} />
          </button>
          <span className="cs-num min-w-7 text-center text-sm text-text-base">{quantity}</span>
          <button type="button" onClick={() => setQuantity(Math.min(most, quantity + 1))} disabled={quantity >= most} aria-label={`${t("common.increase")} ${label}`} className="cs-step cs-mini-step disabled:opacity-30">
            <Plus size={12} />
          </button>
          <button
            type="button"
            onClick={() => onBuy(quantity, total)}
            disabled={busy || most <= 0 || !affordable}
            className="ml-auto inline-flex min-h-9 items-center rounded border border-accent-gold/40 bg-accent-gold/10 px-3 text-xs text-accent-gold hover:bg-accent-gold/20 disabled:opacity-50"
          >
            {t("shop.buyFor", { price: formatPrice(total, shop) })}
          </button>
          {offer.soldOut ? (
            <p className="w-full text-xs text-text-faint">{t("shop.soldOut")}</p>
          ) : atCap ? (
            <p className="w-full text-xs text-text-faint">{t("potions.atMax")}</p>
          ) : (
            !affordable && <p className="w-full text-xs text-accent-red">{t("shop.tooPoor")}</p>
          )}
        </div>
      )}
    </div>
  );
}
