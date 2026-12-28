import { describe, expect, it } from "vitest";
import { CAMPAIGN_TABS, CATALOG_TABS, campaignBasePath, campaignTabs, parseCampaignTab } from "./tabs";

describe("parseCampaignTab", () => {
  it("keeps every known tab", () => {
    for (const tab of CAMPAIGN_TABS) expect(parseCampaignTab(tab)).toBe(tab);
  });

  it("opens Overview without a tab or with an unknown one", () => {
    expect(parseCampaignTab(null)).toBe("overview");
    expect(parseCampaignTab("")).toBe("overview");
    expect(parseCampaignTab("stash")).toBe("overview");
  });
});

describe("the tabs of a ready campaign", () => {
  it("shows no party, and opens Overview for it", () => {
    expect(campaignTabs("catalog")).toEqual(["overview", "sessions", "box"]);
    expect(campaignTabs("campaign")).toEqual(CAMPAIGN_TABS);
    expect(parseCampaignTab("party", CATALOG_TABS)).toBe("overview");
    expect(parseCampaignTab("box", CATALOG_TABS)).toBe("box");
  });

  it("lives under its own address", () => {
    expect(campaignBasePath("catalog")).toBe("/published-campaigns");
    expect(campaignBasePath("campaign")).toBe("/campaigns");
  });
});
