"use client";

import { errorMessage, loadErrorMessage } from "@/lib/api/error-message";
import { ApiError } from "@/lib/api/client";
import Link from "next/link";
import { useT } from "@/lib/i18n";
import { usePlayerCampaignPage } from "@/hooks/usePlayerCampaignPage";
import { PlayerSessionCard } from "@/components/campaign/player-session-card";
import { RefreshFailed } from "@/components/ui/refresh-failed";
import { PlayerCampaignHeader } from "./player-campaign-header";
import { PlayerAttachCharacter } from "./player-attach-character";
import { PlayerSummary } from "./player-summary";
import { PlayerParty } from "./player-party";
import { TransferOfferNotice } from "./transfer-offer-notice";
import { AiNotice } from "@/components/privacy/ai-notice";

interface PlayerCampaignViewProps {
  campaignId: number;
  previewMode?: boolean;
}

export function PlayerCampaignView({ campaignId, previewMode = false }: PlayerCampaignViewProps) {
  const {
    data, isLoading, error, allItems, allEquipment, handleLeave, leavePending,
    attachable, attachId, setAttachId, handleAttach, attachPending, attachError, transferOffer,
  } = usePlayerCampaignPage(campaignId);
  const { t } = useT();

  if (isLoading) return <p className="text-text-muted">{t("campaign.loading")}</p>;
  // No longer in the campaign (removed by the DM, or left elsewhere): say so
  // instead of showing the last loaded version.
  if (error instanceof ApiError && error.status === 404) {
    return (
      <div className="rounded-lg border border-border bg-bg-surface p-6 text-center space-y-3">
        <p className="text-text-base">{errorMessage(error)}</p>
        <Link href="/campaigns" className="inline-flex items-center text-sm text-accent-gold hover:underline pointer-coarse:min-h-11">
          {t("campaign.backToCampaigns")}
        </Link>
      </div>
    );
  }
  if (error && !data) return <p className="text-accent-red">{loadErrorMessage(error, "campaign.loadError", "campaign.notFound")}</p>;
  if (!data) return <p className="text-accent-red">{t("campaign.notFound")}</p>;

  const needsCharacter = !previewMode && !data.myCharacter;

  return (
    <div className="space-y-6">
      <RefreshFailed error={error} />
      <PlayerCampaignHeader campaign={data.campaign} previewMode={previewMode} leavePending={leavePending} onLeave={handleLeave} />

      {/* The DM offers this player the campaign. */}
      {!previewMode && transferOffer && <TransferOfferNotice campaignId={campaignId} campaignName={data.campaign.name} />}

      {/* Attach a character when the player joined without one */}
      {needsCharacter && (
        <PlayerAttachCharacter
          campaignId={campaignId}
          attachable={attachable}
          attachId={attachId}
          onAttachId={setAttachId}
          onAttach={handleAttach}
          pending={attachPending}
          error={attachError}
        />
      )}

      <PlayerSummary myCharacter={data.myCharacter} allItems={allItems} allEquipment={allEquipment} />

      <PlayerParty party={data.party} myCharacter={data.myCharacter} />

      {/* Sessions */}
      <section className="space-y-4">
        <h2 className="text-lg font-semibold text-text-base">
          {t("campaign.sessionsCount", { count: String(data.sessions.length) })}
        </h2>
        {data.sessions.length === 0 && (
          <p className="text-sm text-text-faint">{t("campaign.noSessions")}</p>
        )}
        {data.sessions.map((session) => (
          <PlayerSessionCard key={session.id} campaignId={campaignId} session={session} />
        ))}
      </section>

      <AiNotice />
    </div>
  );
}
