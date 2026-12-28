"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { usePlayerCampaignView, useLeaveCampaign, useAttachCharacter, useCampaigns } from "@/hooks/useCampaigns";
import { useCharacters } from "@/hooks/useCharacters";
import { useT } from "@/lib/i18n";
import { receivedLoot } from "@/lib/campaign/received";
import { transferOfferOf } from "@/lib/campaign/transfer";

/** The player's campaign page: its view, what was received, leaving and bringing a character. */
export function usePlayerCampaignPage(campaignId: number) {
  const router = useRouter();
  const { data, isLoading, error } = usePlayerCampaignView(campaignId);
  const leaveMutation = useLeaveCampaign();
  const { data: myCharacters } = useCharacters();
  // An offer to take the campaign over, to this player: the list carries it.
  const { data: myCampaigns } = useCampaigns();
  const attachMutation = useAttachCharacter(campaignId);
  const [attachId, setAttachId] = useState<string>("");
  const { t } = useT();

  const attachable = (myCharacters ?? [])
    .filter((c) => c.campaignId == null)
    .map((c) => ({ id: c.id, name: c.name }));

  const { allItems, allEquipment } = useMemo(() => receivedLoot(data), [data]);

  function handleLeave() {
    if (!confirm(t("campaign.leaveConfirm"))) return;
    leaveMutation.mutate(campaignId, { onSuccess: () => router.push("/campaigns") });
  }

  function handleAttach() {
    if (!attachId) return;
    attachMutation.mutate(Number(attachId), { onSuccess: () => setAttachId("") });
  }

  return {
    data, isLoading, error, allItems, allEquipment,
    handleLeave, leavePending: leaveMutation.isPending,
    attachable, attachId, setAttachId, handleAttach, attachPending: attachMutation.isPending, attachError: attachMutation.error,
    transferOffer: transferOfferOf(myCampaigns, campaignId),
  };
}
