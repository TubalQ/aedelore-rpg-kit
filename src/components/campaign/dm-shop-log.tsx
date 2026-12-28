"use client";

import { LOCALE_INFO } from "@/lib/i18n/locales";
import { useClearShopLog, useShopLog } from "@/hooks/useShop";
import { SHOP_LOG_KEEP } from "@/lib/schemas/shop";
import { getRules } from "@/lib/domain/rules";
import { formatPrice, shopRules } from "@/lib/domain/shop";
import { loadErrorMessage } from "@/lib/api/error-message";
import { offerLabel } from "@/lib/character/shop-labels";
import { useT } from "@/lib/i18n";
import { ClearLogButton } from "./clear-log-button";

/**
 * The DM's log of the campaign's shop, newest first: who bought, repaired or
 * sold what, for how much (the DM's equipment by its name), and who haggled
 * with what outcome; the DM clears it.
 */
export function DmShopLog({ campaignId }: { campaignId: number }) {
  const { t, locale } = useT();
  const shop = shopRules(getRules());
  const { data, error, isLoading } = useShopLog(campaignId, !!shop);
  const clear = useClearShopLog(campaignId);
  if (!shop) return null;
  const lines = [
    ...(data?.entries ?? []).map((e) => ({ key: `e${e.id}`, at: e.at, entry: e, haggle: null })),
    ...(data?.haggles ?? []).map((h) => ({ key: `h${h.id}`, at: h.at, entry: null, haggle: h })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const when = new Intl.DateTimeFormat(LOCALE_INFO[locale].tag, { dateStyle: "short", timeStyle: "short" });

  return (
    <section className="rounded-lg border border-border bg-bg-surface p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-text-base">{t("campaign.shopLog")}</h2>
        {lines.length > 0 && <ClearLogButton confirmKey="campaign.clearShopLogConfirm" pending={clear.isPending} clear={() => clear.mutateAsync()} />}
      </div>
      <p className="text-xs text-text-muted">{t("campaign.shopLogHint", { keep: SHOP_LOG_KEEP })}</p>
      {isLoading ? (
        <p className="text-sm text-text-muted">{t("steal.loading")}</p>
      ) : error && !data ? (
        <p className="text-sm text-accent-red">{loadErrorMessage(error, "campaign.loadCharactersError", "campaign.notFound")}</p>
      ) : lines.length === 0 ? (
        <p className="text-sm text-text-faint">{t("campaign.shopLogEmpty")}</p>
      ) : (
        <ul className="divide-y divide-border">
          {lines.map(({ key, at, entry: e, haggle: h }) => (
            <li key={key} className="py-2 text-sm">
              {h ? (
                <p className={h.success ? "text-accent-green" : "text-accent-red"}>
                  {t(h.success ? "campaign.shopHaggleWon" : "campaign.shopHaggleLost", { character: h.character, percent: Math.abs(h.percent) })}
                </p>
              ) : e ? (
                <p className="text-text-base">
                  {e.action === "buy"
                    ? t("campaign.shopLogBuy", { character: e.character, count: e.quantity, item: offerLabel({ kind: e.kind, name: e.itemName }, locale) })
                    : e.action === "sell"
                      ? t("campaign.shopLogSell", { character: e.character, count: e.quantity, item: offerLabel({ kind: e.kind, name: e.itemName }, locale) })
                      : t("campaign.shopLogRepair", { character: e.character, item: e.itemName })}
                  {": "}
                  <span className="font-mono text-accent-gold">{formatPrice(e.price, shop)}</span>
                </p>
              ) : null}
              <p className="font-mono text-xs text-text-muted">{when.format(new Date(at))}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
