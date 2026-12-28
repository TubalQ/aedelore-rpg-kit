import { describe, expect, it } from "vitest";
import type { CampaignWithCounts } from "@/lib/schemas/campaign";
import { ownCampaignsWithPlayers } from "./account-deletion";

const campaign = (id: number, role: "dm" | "player", playerCount: number): CampaignWithCounts => ({
  id,
  userId: "u",
  name: `C${id}`,
  description: null,
  shareCode: null,
  catalogStatus: null,
  catalogLang: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
  deletedAt: null,
  sessionCount: 0,
  playerCount,
  role,
  lastActiveSessionId: null,
  transferOffer: null,
});

describe("ownCampaignsWithPlayers", () => {
  it("lists the campaigns the user runs that have players, not the ones they play in", () => {
    const list = [campaign(1, "dm", 4), campaign(2, "dm", 0), campaign(3, "player", 3)];
    expect(ownCampaignsWithPlayers(list).map((c) => c.id)).toEqual([1]);
  });
});
