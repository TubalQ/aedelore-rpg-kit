"use client";

import { useState } from "react";
import { Pencil } from "lucide-react";
import { SHOP_MERCHANT_NAME_MAX, type ShopHaggle, type ShopMerchant, type ShopStockOffer } from "@/lib/schemas/shop";
import type { ShopRules } from "@/systems/types";
import { formatPrice } from "@/lib/domain/shop";
import { merchantLine, offerLabel } from "@/lib/character/shop-labels";
import { tRaceIfKnown } from "@/lib/i18n/game-terms";
import { useT } from "@/lib/i18n";
import { PriceArrow } from "@/components/character/shop-buy-row";

interface DmShopMerchantProps {
  merchant: ShopMerchant | null;
  busy: boolean;
  /** Saves the visit's name; null puts the list's name back. Resolves to whether it was saved. */
  onRename: (name: string | null) => Promise<boolean>;
}

/**
 * The visit's merchant, for the DM: name, race and line, with a small button
 * to rename them for the visit (Save) or put the list's name back (Reset).
 * A failed save keeps the field open; its error toasts by the mutation cache.
 */
export function DmShopMerchant({ merchant, busy, onRename }: DmShopMerchantProps) {
  const { t, locale } = useT();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  if (!merchant) return <p className="text-xs text-text-faint">{t("campaign.shopMerchantNone")}</p>;
  const race = tRaceIfKnown(merchant.race, locale);

  async function save(next: string | null): Promise<void> {
    if (await onRename(next)) setEditing(false);
  }

  return (
    <div className="space-y-1 text-sm">
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 text-text-base">{race ? t("campaign.shopMerchantWithRace", { name: merchant.name, race }) : t("campaign.shopMerchant", { name: merchant.name })}</p>
        <button
          type="button"
          onClick={() => {
            setName(merchant.name);
            setEditing(!editing);
          }}
          aria-expanded={editing}
          aria-label={t("campaign.shopMerchantEdit")}
          title={t("campaign.shopMerchantEdit")}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded border border-border text-text-muted hover:text-text-base"
        >
          <Pencil size={14} aria-hidden="true" />
        </button>
      </div>
      <p className="text-xs italic text-text-muted">{merchantLine(merchant, locale)}</p>
      {editing && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const trimmed = name.trim();
            if (trimmed) void save(trimmed);
          }}
        >
          <label className="min-w-0 flex-1 basis-40 text-xs text-text-muted">
            {t("campaign.shopMerchantName")}
            <input
              value={name}
              maxLength={SHOP_MERCHANT_NAME_MAX}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 block w-full rounded-md border border-border bg-bg-base px-2 py-1.5 text-sm text-text-base focus:border-accent-gold/50 focus:outline-none"
            />
          </label>
          <button
            type="submit"
            disabled={busy || !name.trim()}
            className="inline-flex min-h-9 items-center rounded border border-accent-gold/40 bg-accent-gold/10 px-3 text-xs text-accent-gold hover:bg-accent-gold/20 disabled:opacity-50"
          >
            {t("common.save")}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void save(null)}
            className="inline-flex min-h-9 items-center rounded border border-border px-3 text-xs text-text-muted hover:text-text-base disabled:opacity-50"
          >
            {t("campaign.shopMerchantReset")}
          </button>
        </form>
      )}
    </div>
  );
}

/**
 * The visit's stock for the DM, folded away by default: each item with its
 * visit price (before Worthiness and haggles), an arrow against the usual
 * price, how many are left and the day's find; then the visit's haggles.
 */
export function DmShopStockList({ stock, haggles, shop }: { stock: readonly ShopStockOffer[]; haggles: readonly ShopHaggle[]; shop: ShopRules }) {
  const { t, locale } = useT();
  return (
    <div className="space-y-2">
      <details className="rounded border border-border/60 p-2">
        <summary className="cursor-pointer text-sm text-text-base">{t("campaign.shopStock", { count: stock.length })}</summary>
        {stock.length === 0 ? (
          <p className="mt-2 text-xs text-text-faint">{t("campaign.shopStockEmpty")}</p>
        ) : (
          <ul className="mt-2 space-y-1 text-sm">
            {stock.map((o) => (
              <li key={`${o.kind}:${o.group}:${o.name}`} className={`flex flex-wrap items-center gap-x-1.5 ${o.soldOut ? "text-text-faint" : "text-text-base"}`}>
                <span className="min-w-0">{offerLabel(o, locale)}</span>
                {o.deal && <span className="rounded border border-accent-gold/50 px-1 text-[10px] uppercase tracking-wide text-accent-gold">{t("shop.deal")}</span>}
                <span className="ml-auto inline-flex items-center gap-1 font-mono text-xs">
                  <PriceArrow offer={o} />
                  {formatPrice(o.base, shop)}
                </span>
                <span className="w-full text-xs text-text-muted">{o.soldOut ? t("shop.soldOut") : t("shop.stockLeft", { count: o.stock })}</span>
              </li>
            ))}
          </ul>
        )}
      </details>
      <div>
        <p className="text-xs uppercase tracking-wide text-text-faint">{t("campaign.shopHaggles")}</p>
        {haggles.length === 0 ? (
          <p className="text-xs text-text-faint">{t("campaign.shopHagglesNone")}</p>
        ) : (
          <ul className="space-y-0.5 text-sm">
            {haggles.map((h) => (
              <li key={h.characterId} className={h.success ? "text-accent-green" : "text-accent-red"}>
                {t(h.success ? "campaign.shopHaggleWon" : "campaign.shopHaggleLost", { character: h.character, percent: Math.abs(h.percent) })}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
