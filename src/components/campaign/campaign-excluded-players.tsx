"use client";

import { useExcludedPlayers, useLiftExclusion } from "@/hooks/useCampaigns";
import { useT } from "@/lib/i18n";

/** Players the DM removed, each with Lift exclusion; nothing when there are none. */
export function CampaignExcludedPlayers({ campaignId }: { campaignId: number }) {
  const { t } = useT();
  const { data: excluded } = useExcludedPlayers(campaignId);
  const liftMutation = useLiftExclusion(campaignId);

  function handleLiftExclusion(playerId: string) {
    if (!confirm(t("campaign.liftExclusionConfirm"))) return;
    liftMutation.mutate(playerId);
  }

  if (!excluded || excluded.length === 0) return null;
  return (
    <section className="rounded-lg border border-border bg-bg-surface p-4 space-y-3">
      <div>
        <h2 className="text-lg font-semibold text-text-base">{t("campaign.excludedTitle")}</h2>
        <p className="text-xs text-text-muted">{t("campaign.excludedHint")}</p>
      </div>
      <div className="space-y-2">
        {excluded.map((player) => (
          <div key={player.id} className="flex items-center justify-between gap-3 rounded border border-border/50 px-3 py-2">
            <span className="min-w-0 break-words text-text-muted">{player.username ?? t("campaign.unnamedPlayer")}</span>
            <button
              onClick={() => handleLiftExclusion(player.id)}
              disabled={liftMutation.isPending}
              className="shrink-0 text-xs text-accent-gold hover:text-accent-gold/80 disabled:opacity-50 pointer-coarse:min-h-11 pointer-coarse:px-3"
            >
              {t("campaign.liftExclusion")}
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
