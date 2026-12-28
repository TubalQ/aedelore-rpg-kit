"use client";

import { useT } from "@/lib/i18n";
import type { PlayerCampaignView } from "@/lib/db/queries/campaigns";

interface PlayerCampaignHeaderProps {
  campaign: PlayerCampaignView["campaign"];
  previewMode: boolean;
  leavePending: boolean;
  onLeave: () => void;
}

/** The campaign's name, DM and description as a player sees them, and Leave. */
export function PlayerCampaignHeader({ campaign, previewMode, leavePending, onLeave }: PlayerCampaignHeaderProps) {
  const { t } = useT();
  return (
    <div className="flex items-start justify-between">
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold text-text-base">{campaign.name}</h1>
          <span className="rounded bg-accent-purple/20 px-1.5 py-0.5 text-xs font-semibold text-accent-purple">
            {t("campaign.player")}
          </span>
        </div>
        {campaign.dmName && (
          <p className="text-sm text-text-muted mt-1">{t("campaign.dmLabel", { name: campaign.dmName })}</p>
        )}
        {campaign.description && (
          <p className="mt-2 text-text-muted">{campaign.description}</p>
        )}
      </div>
      {!previewMode && (
        <button
          onClick={onLeave}
          disabled={leavePending}
          className="shrink-0 ml-4 text-sm text-accent-red hover:text-accent-red"
        >
          {t("campaign.leave")}
        </button>
      )}
    </div>
  );
}
