"use client";

import { Store } from "lucide-react";
import { SHOP_SIZES } from "@/lib/schemas/shop";
import { getRules } from "@/lib/domain/rules";
import { isCatalogSize, shopRules } from "@/lib/domain/shop";
import { useDmShop, useShopState } from "@/hooks/useShop";
import { loadErrorMessage } from "@/lib/api/error-message";
import { useT } from "@/lib/i18n";
import { DmShopCustomList } from "./dm-shop-custom";
import { DmShopMerchant, DmShopStockList } from "./dm-shop-visit";

/**
 * The DM's shop: open a small, medium or large shop of the game's catalog,
 * or the custom shop of the DM equipment ticked in the stash, while the
 * players are in town, and close it when they are done. The players' Shop
 * button lights up while it is open. A catalog size shows its visit: the
 * merchant (renamed for the visit if the DM likes), Reroll for a new visit,
 * and the stock with the visit's haggles. A game without shop rules has none.
 */
export function DmShopControl({ campaignId }: { campaignId: number }) {
  const { t } = useT();
  const shop = shopRules(getRules());
  const hasShop = !!shop;
  const { data: state, error, isLoading, refetch } = useShopState(campaignId, hasShop);
  const control = useDmShop(campaignId);
  if (!shop) return null;
  const size = state?.size ?? null;
  const open = size !== null;
  const busy = control.isPending || isLoading || !state;
  const catalog = isCatalogSize(size);
  // A failed rename toasts by the mutation cache, and the field stays open.
  const rename = (name: string | null): Promise<boolean> =>
    new Promise((resolve) => control.mutate({ action: "merchant", name }, { onSuccess: () => resolve(true), onError: () => resolve(false) }));

  return (
    <section className="rounded-lg border border-border bg-bg-surface p-4 space-y-3">
      <h2 className="flex items-center gap-2 text-lg font-semibold text-text-base">
        <Store size={16} aria-hidden="true" className={open ? "text-accent-gold" : "text-text-faint"} />
        {t("campaign.shop")}
      </h2>
      <p className="text-xs text-text-muted">{t("campaign.shopHint")}</p>
      {error && !state ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm text-accent-red">{loadErrorMessage(error, "shop.loadError", "campaign.notFound")}</p>
          <button type="button" onClick={() => void refetch()} className="min-h-9 rounded border border-border px-3 text-xs text-text-muted hover:text-text-base">
            {t("common.retry")}
          </button>
        </div>
      ) : (
        <p className={`text-sm ${open ? "text-accent-gold" : "text-text-muted"}`} role="status">
          {isLoading ? t("steal.loading") : open ? t("campaign.shopIsOpen", { size: t(`shop.size.${size}`) }) : t("campaign.shopIsClosed")}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {SHOP_SIZES.map((s) => (
          <button
            key={s}
            type="button"
            disabled={busy || size === s}
            aria-pressed={size === s}
            onClick={() => control.mutate({ action: "open", size: s })}
            className={`inline-flex min-h-9 items-center rounded border px-3 text-xs disabled:opacity-60 ${
              size === s ? "border-accent-gold bg-accent-gold/20 text-accent-gold" : "border-accent-gold/40 bg-accent-gold/10 text-accent-gold hover:bg-accent-gold/20"
            }`}
          >
            {t("campaign.shopOpen", { size: t(`shop.size.${s}`) })}
          </button>
        ))}
        {catalog && (
          <button
            type="button"
            disabled={busy}
            title={t("campaign.shopRerollHint")}
            onClick={() => control.mutate({ action: "reroll" })}
            className="inline-flex min-h-9 items-center rounded border border-accent-gold/40 bg-accent-gold/10 px-3 text-xs text-accent-gold hover:bg-accent-gold/20 disabled:opacity-50"
          >
            {t("campaign.shopReroll")}
          </button>
        )}
        {open && (
          <button
            type="button"
            disabled={busy}
            onClick={() => control.mutate({ action: "close" })}
            className="inline-flex min-h-9 items-center rounded border border-border px-3 text-xs text-text-muted hover:border-accent-red/50 hover:text-accent-red disabled:opacity-50"
          >
            {t("campaign.shopClose")}
          </button>
        )}
      </div>
      {catalog && (
        <>
          <DmShopMerchant merchant={state?.merchant ?? null} busy={busy} onRename={rename} />
          <DmShopStockList stock={state?.stock ?? []} haggles={state?.haggles ?? []} shop={shop} />
        </>
      )}
      {size === "custom" && <DmShopCustomList items={state?.items ?? []} shop={shop} />}
    </section>
  );
}
