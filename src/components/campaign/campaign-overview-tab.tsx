"use client";

import { useSession } from "next-auth/react";
import { useT } from "@/lib/i18n";
import type { CampaignRow } from "@/lib/schemas/campaign";
import { CatalogControls } from "@/components/ready-campaign/catalog-controls";
import { MoveToCatalog } from "@/components/ready-campaign/move-to-catalog";
import { CampaignShareCode } from "./campaign-share-code";
import { CampaignPlayers } from "./campaign-players";
import { CampaignExcludedPlayers } from "./campaign-excluded-players";
import { CampaignTransfer } from "./campaign-transfer";

interface CampaignOverviewTabProps {
  campaign: CampaignRow;
  /** The campaign has no players (read): an admin's such campaign can become a ready campaign. */
  withoutPlayers: boolean;
  onStartEditing: () => void;
}

export function CampaignOverviewTab({ campaign, withoutPlayers, onStartEditing }: CampaignOverviewTabProps) {
  const { t } = useT();
  const { data: session } = useSession();

  return (
    <div className="space-y-6">
      {/* Description */}
      <section className="rounded-lg border border-border bg-bg-surface p-4">
        {campaign.description ? (
          <p className="text-text-muted">{campaign.description}</p>
        ) : (
          <div className="text-center py-4">
            <p className="text-sm text-text-faint">{t("campaign.noDescription")}</p>
            <button
              onClick={onStartEditing}
              className="mt-2 text-sm text-accent-gold hover:text-accent-gold/80 pointer-coarse:min-h-11 pointer-coarse:inline-flex pointer-coarse:items-center"
            >
              {t("campaign.addDescription")}
            </button>
          </div>
        )}
      </section>

      {campaign.catalogStatus && campaign.catalogLang ? (
        // A ready campaign is never played: no code, players or hand-over.
        <CatalogControls campaignId={campaign.id} status={campaign.catalogStatus} lang={campaign.catalogLang} />
      ) : (
        <>
          <CampaignShareCode campaignId={campaign.id} shareCode={campaign.shareCode} />

          <CampaignPlayers campaignId={campaign.id} hasShareCode={campaign.shareCode !== null} />

          {/* Excluded players: shown only when there are any. */}
          <CampaignExcludedPlayers campaignId={campaign.id} />

          <CampaignTransfer campaignId={campaign.id} campaignName={campaign.name} />

          {session?.user?.isAdmin && withoutPlayers && <MoveToCatalog campaignId={campaign.id} />}
        </>
      )}
    </div>
  );
}
