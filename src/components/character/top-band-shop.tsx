"use client";

import { useEffect, useRef, useState } from "react";
import { Store } from "lucide-react";
import type { CharacterData } from "@/lib/schemas/character";
import { getRules } from "@/lib/domain/rules";
import { shopRules } from "@/lib/domain/shop";
import { useShopState } from "@/hooks/useShop";
import { useToastStore } from "@/stores/toast-store";
import { useT } from "@/lib/i18n";
import { startingGearLocked } from "@/lib/character/starting-gear";
import { ShopDialog } from "./shop-dialog";

interface TopBandShopProps {
  characterId: number;
  campaignId: number | null;
  data: CharacterData;
  /** The character is in a campaign and the viewer is its owner. */
  canUse: boolean;
  /** The race and class step is locked: starting gear can then be sold (startingGearLocked). */
  raceClassLocked: boolean;
  flush: () => Promise<boolean>;
}

/**
 * The band's Shop button, under the rest buttons: always there for the
 * owner of a character in a campaign, grey while the DM's shop is closed and
 * lit while it is open. A game without shop rules has no button.
 */
export function TopBandShop({ characterId, campaignId, data, canUse, raceClassLocked, flush }: TopBandShopProps) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const addToast = useToastStore((s) => s.addToast);
  const shop = shopRules(getRules());
  const enabled = !!shop && canUse && !!campaignId;
  const { data: state, error } = useShopState(campaignId, enabled);
  const size = state?.size ?? null;
  const isOpen = size !== null;
  // The DM closed the shop with the dialog open: the dialog closes (adjusted
  // while rendering, so a shop opened again does not reopen it) and a toast
  // says why, once, until the shop opens again.
  const [closedOnPlayer, setClosedOnPlayer] = useState(false);
  if (open && !isOpen) {
    setOpen(false);
    setClosedOnPlayer(true);
  } else if (closedOnPlayer && isOpen) {
    setClosedOnPlayer(false);
  }
  // t changes with the language, which reruns the effect while the shop
  // stays closed: the ref keeps it to one toast per closing.
  const closedToastShown = useRef(false);
  useEffect(() => {
    if (!closedOnPlayer) {
      closedToastShown.current = false;
      return;
    }
    if (closedToastShown.current) return;
    closedToastShown.current = true;
    addToast(t("apiError.shopClosed"), "info");
  }, [closedOnPlayer, addToast, t]);
  if (!enabled || !shop || !campaignId) return null;
  // Its state could not be read: the button says so instead of "Closed".
  const status = error && !state ? t("shop.loadError") : isOpen ? t(`shop.size.${size}`) : t("shop.closed");

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        disabled={!isOpen}
        title={isOpen ? undefined : error && !state ? t("shop.loadError") : t("shop.closedHint")}
        aria-label={isOpen ? t("shop.buttonOpen", { size: t(`shop.size.${size}`) }) : `${t("shop.button")}: ${status}`}
        className={`inline-flex min-h-8 w-full flex-col items-center justify-center border px-2 py-1 text-xs uppercase tracking-[0.15em] pointer-coarse:min-h-11 ${
          isOpen
            ? "border-[color:var(--cs-gold-rule)] bg-accent-gold/10 text-[color:var(--cs-gold-bright)] shadow-[0_0_12px_rgba(201,168,76,0.35)] hover:bg-accent-gold/20"
            : "cursor-not-allowed border-border text-text-faint opacity-60"
        }`}
        style={{ fontFamily: "var(--font-heading)" }}
      >
        <span className="inline-flex items-center gap-1.5">
          <Store size={12} aria-hidden="true" />
          {t("shop.button")}
        </span>
        <span className="text-[10px] normal-case tracking-normal">{status}</span>
      </button>
      {open && size !== null && (
        <ShopDialog
          characterId={characterId}
          campaignId={campaignId}
          size={size}
          items={state?.items ?? []}
          held={state?.held ?? []}
          stock={state?.stock ?? []}
          merchant={state?.merchant ?? null}
          haggles={state?.haggles ?? []}
          visit={state?.visit ?? null}
          data={data}
          shop={shop}
          startingLocked={startingGearLocked({ raceClassLocked })}
          flush={flush}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
