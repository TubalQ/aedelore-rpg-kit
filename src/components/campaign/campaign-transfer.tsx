"use client";

import { useEffect, useRef, useState } from "react";
import { useCampaignPlayers, useCampaigns } from "@/hooks/useCampaigns";
import { useCloseTransfer, useOfferTransfer } from "@/hooks/useCampaignTransfer";
import { TRANSFER_ANCHOR, transferOfferOf } from "@/lib/campaign/transfer";
import { useT } from "@/lib/i18n";

/**
 * The DM hands the campaign over to a member: pick a player
 * and offer, or see who the open offer is for and withdraw it.
 */
export function CampaignTransfer({ campaignId, campaignName }: { campaignId: number; campaignName: string }) {
  const { t } = useT();
  const { data: campaigns } = useCampaigns();
  const { data: players } = useCampaignPlayers(campaignId);
  const offerMutation = useOfferTransfer(campaignId);
  const closeMutation = useCloseTransfer(campaignId);
  const [chosen, setChosen] = useState("");
  const offer = transferOfferOf(campaigns, campaignId);
  // A member who deleted their account keeps their character here, but cannot take the campaign over.
  const candidates = players?.filter((p) => !p.accountDeleted);
  const section = useRef<HTMLElement>(null);

  // Come from the account deletion page: the section loads after the page
  // does, so the browser's own jump to #transfer found nothing yet. The
  // players list above it loads with the same query, so the jump waits for it;
  // jumping before left the heading at the bottom of the screen.
  const jumped = useRef(false);
  const playersLoaded = players !== undefined;
  useEffect(() => {
    if (jumped.current || !playersLoaded || window.location.hash !== `#${TRANSFER_ANCHOR}`) return;
    jumped.current = true;
    requestAnimationFrame(() => section.current?.scrollIntoView({ block: "start" }));
  }, [playersLoaded]);

  const unknown = t("campaign.unnamedPlayer");

  function handleOffer() {
    const player = candidates?.find((p) => p.id === chosen);
    if (!player) return;
    if (!confirm(t("campaign.transfer.offerConfirm", { name: player.username ?? unknown, campaign: campaignName }))) return;
    offerMutation.mutate({ userId: player.id }, { onSuccess: () => setChosen("") });
  }

  return (
    <section id={TRANSFER_ANCHOR} ref={section} className="rounded-lg border border-border bg-bg-surface p-4 space-y-3 scroll-mt-4">
      <h2 className="text-lg font-semibold text-text-base">{t("campaign.transfer.title")}</h2>
      <p className="text-sm text-text-muted">{t("campaign.transfer.hint")}</p>
      {offer ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-accent-gold/40 bg-accent-gold/5 px-3 py-2">
          <span className="text-sm text-text-base">{t("campaign.transfer.pending", { name: offer.name ?? unknown })}</span>
          <button
            onClick={() => closeMutation.mutate()}
            disabled={closeMutation.isPending}
            className="text-sm text-accent-red hover:text-accent-red/80 disabled:opacity-50 pointer-coarse:min-h-11 pointer-coarse:px-3"
          >
            {t("campaign.transfer.withdraw")}
          </button>
        </div>
      ) : candidates && candidates.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="transfer-player">{t("campaign.transfer.choose")}</label>
          <select
            id="transfer-player"
            value={chosen}
            onChange={(e) => setChosen(e.target.value)}
            className="rounded border border-border bg-bg-base px-2 py-1.5 text-sm text-text-base pointer-coarse:min-h-11"
          >
            <option value="">{t("campaign.transfer.choose")}</option>
            {candidates.map((p) => (
              <option key={p.id} value={p.id}>{p.username ?? unknown}</option>
            ))}
          </select>
          <button
            onClick={handleOffer}
            disabled={!chosen || offerMutation.isPending}
            className="rounded-lg bg-accent-gold/20 px-3 py-1.5 text-sm font-medium text-accent-gold hover:bg-accent-gold/30 disabled:opacity-50 pointer-coarse:min-h-11"
          >
            {t("campaign.transfer.offer")}
          </button>
        </div>
      ) : (
        <p className="text-sm text-text-faint">{t("campaign.transfer.noPlayers")}</p>
      )}
    </section>
  );
}
