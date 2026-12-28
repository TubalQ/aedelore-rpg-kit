"use client";

import { Package, Sword } from "lucide-react";
import { useT } from "@/lib/i18n";
import type { PlayerCampaignView } from "@/lib/db/queries/campaigns";
import type { ReceivedEquipment, ReceivedItem } from "@/lib/campaign/received";
import { equipmentTypeLabel, rarityLabel } from "@/lib/domain/equipment-labels";
import { isCommon } from "@/lib/session/player-card";

interface PlayerSummaryProps {
  myCharacter: PlayerCampaignView["myCharacter"];
  allItems: ReceivedItem[];
  allEquipment: ReceivedEquipment[];
}

/** The player's summary: XP left and everything the character received. */
export function PlayerSummary({ myCharacter, allItems, allEquipment }: PlayerSummaryProps) {
  const { t } = useT();
  const hasLoot = allItems.length > 0 || allEquipment.length > 0;
  return (
    <section className="rounded-lg border border-border bg-bg-surface p-4 space-y-3">
      <h2 className="text-lg font-semibold text-text-base">{t("campaign.mySummary")}</h2>
      {myCharacter && (
        <div className="flex items-center gap-4 text-sm">
          <span className="text-text-muted">{t("progression.xp")}</span>
          <span className="font-mono text-accent-gold">{myCharacter.xp - myCharacter.xpSpent}</span>
          <span className="text-xs text-text-faint">
            {t("campaign.xpDetail", { total: myCharacter.xp, spent: myCharacter.xpSpent })}
          </span>
        </div>
      )}
      {hasLoot ? (
        <div className="space-y-3">
          {allItems.length > 0 && (
            <div className="space-y-1.5">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold text-accent-gold">
                <Package size={12} />
                {t("campaign.receivedItems")}
              </h3>
              {allItems.map((it, i) => (
                <div key={i} className="flex items-center gap-2 border-l-2 border-accent-gold/40 pl-2">
                  <span className="text-sm text-text-base font-medium">{it.name}</span>
                  {it.description && (
                    <span className="text-xs text-text-faint">{it.description}</span>
                  )}
                  {it.sessionNumber != null && (
                    <span className="ml-auto text-[10px] text-text-faint">
                      {t("campaign.fromSession", { n: String(it.sessionNumber) })}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
          {allEquipment.length > 0 && (
            <div className="space-y-1.5">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold text-accent-green">
                <Sword size={12} />
                {t("campaign.receivedEquipment")}
              </h3>
              {allEquipment.map((eq, i) => (
                <div key={i} className="flex items-center gap-2 border-l-2 border-accent-green/40 pl-2">
                  <span className="text-sm text-text-base font-medium">{eq.name}</span>
                  <span className="text-xs text-text-faint">{equipmentTypeLabel(eq.type, t)}</span>
                  {!isCommon(eq.rarity) && (
                    <span className="text-xs text-accent-gold">{rarityLabel(eq.rarity, t)}</span>
                  )}
                  {eq.sessionNumber != null && (
                    <span className="ml-auto text-[10px] text-text-faint">
                      {t("campaign.fromSession", { n: String(eq.sessionNumber) })}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <p className="text-sm text-text-faint">{t("campaign.noItemsYet")}</p>
      )}
    </section>
  );
}
