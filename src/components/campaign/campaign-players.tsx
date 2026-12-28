"use client";

import { useState } from "react";
import { useCampaignPlayers, useRemovePlayer } from "@/hooks/useCampaigns";
import { useT, tRace, tClass } from "@/lib/i18n";
import type { CampaignPlayer } from "@/lib/schemas/campaign";
import { RemovePlayerDialog } from "./remove-player-dialog";

/** The campaign's players with their characters, and Remove for each. */
export function CampaignPlayers({ campaignId, hasShareCode }: { campaignId: number; hasShareCode: boolean }) {
  const { t, locale } = useT();
  const { data: players } = useCampaignPlayers(campaignId);
  const removePlayerMutation = useRemovePlayer(campaignId);
  const [removing, setRemoving] = useState<CampaignPlayer | null>(null);

  function handleRemove(newCode: boolean) {
    if (!removing) return;
    removePlayerMutation.mutate({ playerId: removing.id, newCode }, { onSuccess: () => setRemoving(null) });
  }

  return (
    <section className="rounded-lg border border-border bg-bg-surface p-4 space-y-3">
      <h2 className="text-lg font-semibold text-text-base">
        {t("campaign.playersCount", { count: players?.length ?? 0 })}
      </h2>
      {players && players.length > 0 ? (
        <div className="space-y-2">
          {players.map((player) => (
            <div
              key={player.id}
              className="flex items-center justify-between rounded border border-border/50 px-3 py-2"
            >
              <div>
                <span className="text-text-base">{player.username ?? t("campaign.unnamedPlayer")}</span>
                {player.character && (
                  <span className="ml-2 text-sm text-text-muted">
                    {/* No display name: the name shown is the character's, so it is not repeated. */}
                    {player.username !== player.character.name && <>{"· "}{player.character.name}</>}
                    {(player.character.race || player.character.class) &&
                      ` (${[player.character.race && tRace(player.character.race, locale), player.character.class && tClass(player.character.class, locale)].filter(Boolean).join(" ")})`}
                  </span>
                )}
              </div>
              <button
                onClick={() => setRemoving(player)}
                className="text-xs text-accent-red hover:text-accent-red pointer-coarse:min-h-11 pointer-coarse:px-3"
              >
                {t("campaign.removePlayer")}
              </button>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-sm text-text-faint">{t("campaign.noPlayers")}</p>
      )}
      {removing && (
        <RemovePlayerDialog
          name={removing.username ?? t("campaign.unnamedPlayer")}
          hasShareCode={hasShareCode}
          pending={removePlayerMutation.isPending}
          onRemove={handleRemove}
          onClose={() => setRemoving(null)}
        />
      )}
    </section>
  );
}
