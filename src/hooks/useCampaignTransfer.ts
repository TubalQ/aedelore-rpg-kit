"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { CampaignTransferOfferInput } from "@/lib/schemas/campaign";

// Handing a campaign over. The open offer travels with the
// campaign list (CampaignWithCounts.transferOffer), which the live stream
// refetches when an offer comes or goes. Failures are shown by the global
// mutation error toast.

const CAMPAIGNS_KEY = ["campaigns"] as const;

/** The DM offers the campaign to a member. */
export function useOfferTransfer(campaignId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CampaignTransferOfferInput) =>
      api<{ campaignId: number; userId: string }>(`/api/campaigns/${campaignId}/transfer`, { method: "POST", body: input }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: CAMPAIGNS_KEY, exact: true });
    },
  });
}

/** The DM withdraws the open offer, or the member declines it. */
export function useCloseTransfer(campaignId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      api<{ closed: "withdrawn" | "declined" }>(`/api/campaigns/${campaignId}/transfer`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: CAMPAIGNS_KEY, exact: true });
    },
  });
}

/** The member takes the campaign over: the list then says they are its DM, and the page shows the DM's view. */
export function useAcceptTransfer(campaignId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<{ campaignId: number }>(`/api/campaigns/${campaignId}/transfer/accept`, { method: "POST" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: CAMPAIGNS_KEY });
      qc.invalidateQueries({ queryKey: ["sessions"] });
      qc.invalidateQueries({ queryKey: ["characters"] });
    },
    // An offer withdrawn or gone meanwhile (a stale tab): the toast says so, and
    // the list read again takes the notice away.
    onError: () => qc.invalidateQueries({ queryKey: CAMPAIGNS_KEY, exact: true }),
  });
}
