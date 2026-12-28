import { describe, expect, it } from "vitest";
import { campaignReturn, nameStepError, returnAfterCreate, wizardRaceClass } from "./create-wizard";

describe("campaignReturn", () => {
  it("takes a campaign page and its id", () => {
    expect(campaignReturn("/campaigns/12")).toEqual({ returnTo: "/campaigns/12", campaignId: 12 });
    expect(campaignReturn("/campaigns/12/sessions")).toEqual({ returnTo: "/campaigns/12/sessions", campaignId: 12 });
  });

  it("keeps the campaign list as a target without an id", () => {
    expect(campaignReturn("/campaigns")).toEqual({ returnTo: "/campaigns", campaignId: null });
  });

  it("refuses anything outside the campaign pages", () => {
    expect(campaignReturn(null)).toEqual({ returnTo: null, campaignId: null });
    expect(campaignReturn("https://example.org/campaigns/1")).toEqual({ returnTo: null, campaignId: null });
    expect(campaignReturn("/characters/3")).toEqual({ returnTo: null, campaignId: null });
  });
});

describe("returnAfterCreate", () => {
  it("is a target the wizard accepts when it comes from the join page", () => {
    expect(campaignReturn("/campaigns/join?code=ABCD1234")).toEqual({ returnTo: "/campaigns/join?code=ABCD1234", campaignId: null });
  });

  it("brings the player back to the join page with the code and the new character picked", () => {
    expect(returnAfterCreate("/campaigns/join?code=ABCD1234", 7)).toBe("/campaigns/join?code=ABCD1234&character=7");
    expect(returnAfterCreate("/campaigns/join", 7)).toBe("/campaigns/join?character=7");
  });

  it("returns to any other campaign page as it was", () => {
    expect(returnAfterCreate("/campaigns/12", 7)).toBe("/campaigns/12");
    expect(returnAfterCreate("/campaigns", 7)).toBe("/campaigns");
  });

  it("returns as it was while no character is created", () => {
    expect(returnAfterCreate("/campaigns/join?code=ABCD1234", null)).toBe("/campaigns/join?code=ABCD1234");
  });
});

describe("nameStepError", () => {
  it("asks for a name when it is empty or blank", () => {
    expect(nameStepError("")).toBe("character.enterName");
    expect(nameStepError("   ")).toBe("character.enterName");
  });

  it("refuses a reserved name and lets an ordinary one through", () => {
    expect(nameStepError(" DM ")).toBe("character.reservedName");
    expect(nameStepError("Dmitri")).toBeNull();
  });
});

describe("wizardRaceClass", () => {
  it("needs both race and class", () => {
    expect(wizardRaceClass("", "SomeClass", "")).toBeNull();
    expect(wizardRaceClass("SomeRace", "", "")).toBeNull();
  });

  it("leaves religion out when none is picked", () => {
    expect(wizardRaceClass("SomeRace", "SomeClass", "")).toEqual({ race: "SomeRace", class: "SomeClass" });
    expect(wizardRaceClass("SomeRace", "SomeClass", "SomeFaith")).toEqual({ race: "SomeRace", class: "SomeClass", religion: "SomeFaith" });
  });
});
