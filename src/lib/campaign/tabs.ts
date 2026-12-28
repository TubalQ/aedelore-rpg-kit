export const CAMPAIGN_TABS = ["overview", "party", "sessions", "box"] as const;

export type CampaignTab = (typeof CAMPAIGN_TABS)[number];

/** A ready campaign in the catalog has no party: it is never played. */
export const CATALOG_TABS = ["overview", "sessions", "box"] as const satisfies readonly CampaignTab[];

/** Where the DM's campaign page is shown: an ordinary campaign, or a ready campaign in the admin's catalog. */
export type CampaignDetailMode = "campaign" | "catalog";

/** The tabs a campaign page of the mode shows. */
export function campaignTabs(mode: CampaignDetailMode): readonly CampaignTab[] {
  return mode === "catalog" ? CATALOG_TABS : CAMPAIGN_TABS;
}

/** The address of the DM's campaign page of the mode. */
export function campaignBasePath(mode: CampaignDetailMode): string {
  return mode === "catalog" ? "/published-campaigns" : "/campaigns";
}

/** The campaign page's tab from the URL's ?tab=, Overview for anything else (or a tab the page does not show). */
export function parseCampaignTab(raw: string | null, tabs: readonly CampaignTab[] = CAMPAIGN_TABS): CampaignTab {
  return tabs.find((tab) => tab === raw) ?? "overview";
}
