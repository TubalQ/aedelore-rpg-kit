import type { CampaignTransferOffer, CampaignWithCounts } from "@/lib/schemas/campaign";

/** The campaigns the user is offered to take over. */
export function offersToMe(campaigns: readonly CampaignWithCounts[]): CampaignWithCounts[] {
  return campaigns.filter((c) => c.role === "player" && c.transferOffer != null);
}

/** The open offer to hand this campaign over, as the list gives it to the user; null for none. */
export function transferOfferOf(campaigns: readonly CampaignWithCounts[] | undefined, campaignId: number): CampaignTransferOffer | null {
  return campaigns?.find((c) => c.id === campaignId)?.transferOffer ?? null;
}

/** The id of the DM's transfer section on the campaign's overview. */
export const TRANSFER_ANCHOR = "transfer";

/** Where the DM hands a campaign over: its overview, at the transfer section. */
export function transferHref(campaignId: number): string {
  return `/campaigns/${campaignId}?tab=overview#${TRANSFER_ANCHOR}`;
}
