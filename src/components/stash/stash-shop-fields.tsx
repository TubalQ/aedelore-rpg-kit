"use client";

import { useId, useState } from "react";
import { SHOP_PRICE_TEXT_MAX, SHOP_STOCK_MAX, type StashShop } from "@/lib/schemas/shop";
import type { ShopRules } from "@/systems/types";
import { formatPrice } from "@/lib/domain/shop";
import { dmBase } from "@/lib/character/shop-dm";
import { parseShopStock, stashShopChanges, stashShopDraft, type StashShopDraft } from "@/lib/stash/shop-fields";
import { useSetStashShop } from "@/hooks/useStash";
import { useToastStore } from "@/stores/toast-store";
import { useT } from "@/lib/i18n";

interface StashShopFieldsProps {
  campaignId: number;
  stashId: number;
  /** The entry's place in the custom shop as the live stash list has it. */
  stored: StashShop;
  shop: ShopRules;
}

/**
 * A piece of DM equipment's price, stock and tick in the custom shop, for
 * the DM, under the item in the stash. The tick needs a price that reads as
 * at least 1 cp. Only the fields changed are sent, so a purchase made while
 * the form is open is not written over unless the DM types a new stock.
 */
export function StashShopFields({ campaignId, stashId, stored, shop }: StashShopFieldsProps) {
  const { t } = useT();
  const save = useSetStashShop(campaignId);
  const addToast = useToastStore((s) => s.addToast);
  // Only what the DM typed; the rest shows the live values, so the stock
  // follows purchases until the DM types one.
  const [touched, setTouched] = useState<Partial<StashShopDraft>>({});
  const shown: StashShopDraft = { ...stashShopDraft(stored), ...touched };
  const base = dmBase(shown.price, shop);
  const priced = base !== null;
  const changes = stashShopChanges(touched, stored);
  const dirty = changes !== null && Object.keys(changes).length > 0;
  const edit = (patch: Partial<StashShopDraft>) => setTouched({ ...touched, ...patch });
  const priceBad = !priced && shown.price.trim() !== "";
  const stockBad = touched.stock !== undefined && parseShopStock(touched.stock) === null;
  const ids = useId();
  const priceHintId = `${ids}-price`;
  const stockErrorId = `${ids}-stock`;
  const needsPriceId = `${ids}-needs-price`;

  function submit(): void {
    if (!changes || !dirty) return;
    save.mutate(
      { id: stashId, input: changes },
      {
        onSuccess: () => {
          setTouched({});
          addToast(t("stash.shopSaved"), "success");
        },
      },
    );
  }

  return (
    <section className="space-y-2 rounded-lg border border-border bg-bg-base p-3">
      <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-text-faint">{t("stash.shopTitle")}</h3>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-32 flex-1 flex-col gap-1 text-xs text-text-muted">
          {t("stash.shopPrice")}
          <input
            type="text"
            value={shown.price}
            maxLength={SHOP_PRICE_TEXT_MAX}
            placeholder="10 gp"
            aria-invalid={priceBad ? true : undefined}
            aria-describedby={priceHintId}
            onChange={(e) => edit({ price: e.target.value })}
            className="rounded-md border border-border bg-bg-surface px-2 py-1.5 text-sm text-text-base focus:border-accent-gold/50 focus:outline-none"
          />
        </label>
        <label className="flex w-24 flex-col gap-1 text-xs text-text-muted">
          {t("stash.shopStock")}
          <input
            type="number"
            min={0}
            max={SHOP_STOCK_MAX}
            step={1}
            value={shown.stock}
            aria-invalid={stockBad ? true : undefined}
            aria-describedby={stockBad ? stockErrorId : undefined}
            onChange={(e) => edit({ stock: e.target.value })}
            className="rounded-md border border-border bg-bg-surface px-2 py-1.5 text-sm text-text-base focus:border-accent-gold/50 focus:outline-none"
          />
        </label>
      </div>
      <p id={priceHintId} className={`text-xs ${priceBad ? "text-accent-red" : "text-text-faint"}`}>
        {priced ? formatPrice(base, shop) : t("stash.shopPriceHint")}
      </p>
      {stockBad && (
        <p id={stockErrorId} role="alert" className="text-xs text-accent-red">
          {t("stash.shopStockInvalid", { max: SHOP_STOCK_MAX })}
        </p>
      )}
      <label className="flex items-center gap-2 text-sm text-text-base">
        <input
          type="checkbox"
          checked={priced && shown.included}
          disabled={!priced}
          aria-describedby={priced ? undefined : needsPriceId}
          onChange={(e) => edit({ included: e.target.checked })}
        />
        {t("stash.shopIncluded")}
      </label>
      {!priced && (
        <p id={needsPriceId} className="text-xs text-text-faint">
          {t("stash.shopNeedsPrice")}
        </p>
      )}
      <button
        type="button"
        onClick={submit}
        disabled={!dirty || save.isPending || priceBad}
        className="inline-flex min-h-9 items-center rounded border border-accent-gold/40 bg-accent-gold/10 px-3 text-xs text-accent-gold hover:bg-accent-gold/20 disabled:opacity-50"
      >
        {t("common.save")}
      </button>
    </section>
  );
}
