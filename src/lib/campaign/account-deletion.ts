import type { CampaignWithCounts } from "@/lib/schemas/campaign";

/**
 * The user's own campaigns that have players: deleting the account puts them
 * in the trash with it, and the players lose them (the account deletion
 * warning lists them).
 */
export function ownCampaignsWithPlayers(campaigns: readonly CampaignWithCounts[]): CampaignWithCounts[] {
  return campaigns.filter((c) => c.role === "dm" && c.playerCount > 0);
}
