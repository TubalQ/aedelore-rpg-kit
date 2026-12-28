"use client";

import type { ShopRules } from "@/systems/types";
import type { DmOffer } from "@/lib/character/shop-dm";
import { formatPrice } from "@/lib/domain/shop";
import { EQUIPMENT_TYPE_LABEL_KEYS, EQUIPMENT_TYPES, type EquipmentType } from "@/lib/domain/equipment-labels";
import { useT } from "@/lib/i18n";
import { RarityTag } from "@/components/stash/stash-badges";
import { StashEquipmentView } from "@/components/stash/stash-equipment-view";

interface ShopBuyDmRowProps {
  offer: DmOffer;
  /** Its price for this character, in copper. */
  price: number;
  /** The character already has it: one of each. */
  held: boolean;
  wealth: number;
  shop: ShopRules;
  open: boolean;
  busy: boolean;
  onOpen: () => void;
  onBuy: () => void;
}

/**
 * One piece of DM equipment the custom shop sells, with its price and how
 * many are left; open, its stats and description and the button to buy one.
 * Buy is off while sold out, when the character already has it, or when the
 * purse does not cover it. The server checks all of it again.
 */
export function ShopBuyDmRow({ offer, price, held, wealth, shop, open, busy, onOpen, onBuy }: ShopBuyDmRowProps) {
  const { t } = useT();
  const eq = offer.equipment;
  const type = (EQUIPMENT_TYPES as readonly string[]).includes(eq.type) ? t(EQUIPMENT_TYPE_LABEL_KEYS[eq.type as EquipmentType]) : "";
  const affordable = price <= wealth;
  const stock = offer.soldOut ? t("shop.soldOut") : t("shop.stockLeft", { count: offer.stock });
  // The price says why Buy is off: muted when it is not for sale to this
  // character at all, red only when the purse is the reason.
  const priceTone = offer.soldOut || held ? "text-text-faint" : affordable ? "text-accent-gold" : "text-accent-red";

  return (
    <div className="rounded border border-border/50 bg-bg-base">
      <button type="button" onClick={onOpen} aria-expanded={open} className="flex w-full items-center gap-2 px-2.5 py-2 text-left">
        <span className="min-w-0 flex-1">
          <span className="block text-sm text-text-base">{offer.name}</span>
          <span className="block text-xs text-text-faint">{[type, stock, held ? t("shop.alreadyHeld") : ""].filter(Boolean).join(" · ")}</span>
        </span>
        <span className={`shrink-0 font-mono text-xs ${priceTone}`}>{formatPrice(price, shop)}</span>
      </button>
      {open && (
        <div className="space-y-2 border-t border-border/40 px-2.5 py-2">
          <div className="flex flex-wrap gap-2">
            <RarityTag rarity={eq.rarity} />
          </div>
          <StashEquipmentView eq={eq} />
          {eq.description && <p className="whitespace-pre-line text-sm text-text-muted">{eq.description}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onBuy}
              disabled={busy || offer.soldOut || held || !affordable}
              className="ml-auto inline-flex min-h-9 items-center rounded border border-accent-gold/40 bg-accent-gold/10 px-3 text-xs text-accent-gold hover:bg-accent-gold/20 disabled:opacity-50"
            >
              {t("shop.buyFor", { price: formatPrice(price, shop) })}
            </button>
            {offer.soldOut ? (
              <p className="w-full text-xs text-text-faint">{t("shop.soldOut")}</p>
            ) : held ? (
              <p className="w-full text-xs text-text-faint">{t("shop.alreadyHeld")}</p>
            ) : (
              !affordable && <p className="w-full text-xs text-accent-red">{t("shop.tooPoor")}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
