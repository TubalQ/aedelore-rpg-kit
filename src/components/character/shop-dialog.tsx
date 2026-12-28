"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import type { CharacterData } from "@/lib/schemas/character";
import type { ShopAction, ShopDmOffer, ShopDmSource, ShopHaggle, ShopMerchant, ShopSize, ShopStockOffer } from "@/lib/schemas/shop";
import type { ShopRules } from "@/systems/types";
import { formatPrice, purseValue } from "@/lib/domain/shop";
import { characterPercent } from "@/lib/character/shop";
import { merchantLine } from "@/lib/character/shop-labels";
import { isCatalogSize, shopVisitRules } from "@/lib/domain/shop";
import { tRaceIfKnown, tSkill } from "@/lib/i18n/game-terms";
import { shopKey, useShopAction } from "@/hooks/useShop";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { useSheetAction } from "@/hooks/useSheetAction";
import { useToastStore } from "@/stores/toast-store";
import { useT } from "@/lib/i18n";
import { ShopBuy } from "./shop-buy";
import { ShopBuyDm } from "./shop-buy-dm";
import { ShopHaggleRow } from "./shop-haggle";
import { ShopRepair } from "./shop-repair";
import { ShopSell } from "./shop-sell";

interface ShopDialogProps {
  characterId: number;
  campaignId: number;
  size: ShopSize;
  /** What the custom shop offers (empty for a catalog size). */
  items: readonly ShopDmOffer[];
  /** The character's DM items with a price in the stash, for their repair. */
  held: readonly ShopDmSource[];
  /** A catalog size's stock for the visit (empty for the custom shop). */
  stock: readonly ShopStockOffer[];
  /** A catalog size's merchant for the visit, or null. */
  merchant: ShopMerchant | null;
  /** The visit's haggles of the caller's characters. */
  haggles: readonly ShopHaggle[];
  /** A catalog size's visit number, or null; a new visit starts the haggle row over. */
  visit: number | null;
  data: CharacterData;
  shop: ShopRules;
  /** The character's starting gear stays with it (startingGearLocked): the Sell tab leaves it out. */
  startingLocked: boolean;
  /** Saves the sheet's pending edits first: a purchase writes the purse and the pack. */
  flush: () => Promise<boolean>;
  onClose: () => void;
}

type Tab = "buy" | "repair" | "sell";

/**
 * The shop: what the DM's shop of this size sells (the custom shop: the DM's
 * own equipment), at this character's prices, the repairs of its worn armor
 * and shield and of its priced DM items, and what it buys back from the
 * pack. A purchase or repair is paid at once from the purse, a sale into it;
 * the server charges (or pays) the price shown or refuses.
 */
export function ShopDialog({ characterId, campaignId, size, items, held, stock, merchant, haggles, visit, data, shop, startingLocked, flush, onClose }: ShopDialogProps) {
  const { t, locale } = useT();
  const dialog = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useDialogFocus(dialog, true, onClose);
  const action = useShopAction(characterId, campaignId);
  const qc = useQueryClient();
  // The priced DM items follow the caller's characters, which a give or a
  // theft changes without a stash change: read them again once on opening.
  useEffect(() => {
    void qc.invalidateQueries({ queryKey: shopKey(campaignId) });
  }, [qc, campaignId]);
  const addToast = useToastStore((s) => s.addToast);
  const [tab, setTab] = useState<Tab>("buy");
  const { pending: busy, act } = useSheetAction({ flush, run: action.mutateAsync, flushFailedKey: "shop.flushFailed" });

  async function pay(body: ShopAction, done: string): Promise<boolean> {
    const out = await act(body);
    if (out.ok) addToast(done, "success");
    return out.ok;
  }

  const wealth = purseValue({ gold: data.gold, silver: data.silver, copper: data.copper }, shop);
  const percent = characterPercent(data, shop);
  const haggle = haggles.find((h) => h.characterId === characterId) ?? null;
  const catalog = isCatalogSize(size);
  const merchantRace = merchant ? tRaceIfKnown(merchant.race, locale) : null;
  const tabs: { key: Tab; label: string }[] = [
    { key: "buy", label: t("shop.tabBuy") },
    { key: "repair", label: t("shop.tabRepair") },
    { key: "sell", label: t("shop.tabSell") },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center" onClick={onClose}>
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-full flex-col rounded-t-2xl border-t border-border bg-bg-surface p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:max-w-lg sm:rounded-xl sm:border"
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 id={titleId} className="font-display text-lg font-semibold text-text-base">
            {t("shop.title", { size: t(`shop.size.${size}`) })}
          </h3>
          <button type="button" onClick={onClose} aria-label={t("common.close")} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-text-muted">
            <X size={18} />
          </button>
        </div>
        {catalog && merchant && (
          <div className="mb-2 text-sm">
            <p className="text-text-base">{merchantRace ? t("shop.merchant", { name: merchant.name, race: merchantRace }) : merchant.name}</p>
            <p className="text-xs italic text-text-muted">{merchantLine(merchant, locale)}</p>
          </div>
        )}
        <p className="text-sm text-text-muted">
          {t("shop.purse", { money: formatPrice(wealth, shop) })}
          <span className="block font-mono text-xs text-text-faint">{t("shop.purseCoins", { gold: data.gold, silver: data.silver, copper: data.copper })}</span>
        </p>
        {/* Selling has its own Worthiness line (ShopSell): the discount and the surcharge are for buying and repairing. */}
        {percent !== 0 && tab !== "sell" && (
          <p className={`mt-1 text-xs ${percent < 0 ? "text-accent-green" : "text-accent-red"}`}>
            {t(percent < 0 ? "shop.worthinessCheaper" : "shop.worthinessDearer", { percent: Math.abs(percent) })}
          </p>
        )}
        {catalog && (
          <ShopHaggleRow key={visit ?? 0} characterId={characterId} campaignId={campaignId} done={haggle} skill={tSkill(shopVisitRules(shop).haggle.skill, locale)} />
        )}
        <div role="tablist" className="mt-3 flex gap-1 border-b border-border">
          {tabs.map((x) => (
            <button
              key={x.key}
              type="button"
              role="tab"
              aria-selected={tab === x.key}
              onClick={() => setTab(x.key)}
              className={`min-h-9 px-3 text-sm ${tab === x.key ? "border-b-2 border-accent-gold text-text-base" : "text-text-muted hover:text-text-base"}`}
            >
              {x.label}
            </button>
          ))}
        </div>
        <div className="mt-3 min-h-0 flex-1 overflow-y-auto">
          {tab === "buy" &&
            (size === "custom" ? (
              <ShopBuyDm items={items} data={data} shop={shop} wealth={wealth} busy={busy} onBuy={pay} />
            ) : (
              <ShopBuy stock={stock} data={data} shop={shop} haggle={haggle?.percent ?? 0} wealth={wealth} busy={busy} onBuy={pay} />
            ))}
          {tab === "repair" && <ShopRepair data={data} held={held} shop={shop} wealth={wealth} busy={busy} onRepair={pay} />}
          {tab === "sell" && <ShopSell data={data} shop={shop} startingLocked={startingLocked} busy={busy} onSell={pay} />}
        </div>
      </div>
    </div>
  );
}
