"use client";

import { useT } from "@/lib/i18n";
import { CatalogLangBadge, CatalogStatusBadge } from "@/components/ready-campaign/catalog-badges";
import type { CatalogStatus } from "@/lib/schemas/ready-campaign";
import type { Locale } from "@/lib/schemas/preferences";

interface CampaignHeaderProps {
  name: string;
  playerCount: number;
  /** A ready campaign in the admin's catalog: its status and language in place of the players. */
  catalog?: { status: CatalogStatus; lang: Locale } | null;
  sessionCount: number;
  onEdit: () => void;
  onDelete: () => void;
}

/** The DM's campaign heading: name, how many players and sessions, Edit and Delete. */
export function CampaignHeader({ name, playerCount, catalog, sessionCount, onEdit, onDelete }: CampaignHeaderProps) {
  const { t } = useT();
  return (
    <div>
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold text-text-base">{name}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-text-faint">
            {catalog ? (
              <>
                <CatalogStatusBadge status={catalog.status} />
                <CatalogLangBadge lang={catalog.lang} />
              </>
            ) : (
              /* Singular at 1 ("1 players" before). */
              <span>{playerCount} {t(playerCount === 1 ? "campaign.playersOne" : "campaign.players")} ·</span>
            )}
            <span>{sessionCount} {t(sessionCount === 1 ? "campaign.sessionsOne" : "campaign.sessionsMany")}</span>
          </p>
        </div>
        <div className="flex gap-2 shrink-0 ml-4">
          <button
            onClick={onEdit}
            className="rounded-lg border border-border px-3 py-1.5 text-sm text-text-muted hover:bg-bg-surface pointer-coarse:min-h-11"
          >
            {t("common.edit")}
          </button>
          <button
            onClick={onDelete}
            className="rounded-lg border border-accent-red/50 px-3 py-1.5 text-sm text-accent-red hover:bg-accent-red/15 pointer-coarse:min-h-11"
          >
            {t("campaign.deleteCampaign")}
          </button>
        </div>
      </div>
    </div>
  );
}
