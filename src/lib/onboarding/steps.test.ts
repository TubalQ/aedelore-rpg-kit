import { describe, expect, it } from "vitest";
import { accountSteps, characterInCampaign } from "./steps";

describe("characterInCampaign", () => {
  it("is done only when the character is in a campaign", () => {
    expect(characterInCampaign({ campaignId: 3 })).toBe(true);
    expect(characterInCampaign({ campaignId: null })).toBe(false);
  });
});

describe("accountSteps", () => {
  it("leaves both steps open for a new account", () => {
    expect(accountSteps([])).toEqual({ hasCharacter: false, inCampaign: false });
  });

  it("leaves Join a campaign open while no character is in one, whatever campaigns the account has", () => {
    expect(accountSteps([{ campaignId: null }])).toEqual({ hasCharacter: true, inCampaign: false });
  });

  it("ticks Join a campaign when one of the characters is in a campaign, as the sheet does", () => {
    expect(accountSteps([{ campaignId: null }, { campaignId: 4 }])).toEqual({ hasCharacter: true, inCampaign: true });
  });
});
