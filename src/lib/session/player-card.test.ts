import { describe, expect, it } from "vitest";
import { dispositionDot, isCommon, playerSessionContent, rarityClass } from "./player-card";

describe("dispositionDot", () => {
  it("marks hostile dispositions red in both languages", () => {
    expect(dispositionDot("Hostile")).toBe("bg-accent-red");
    expect(dispositionDot("Fientlig mot partyt")).toBe("bg-accent-red");
  });

  it("marks friendly dispositions green", () => {
    expect(dispositionDot("Vänlig")).toBe("bg-accent-green");
    expect(dispositionDot("an ally")).toBe("bg-accent-green");
  });

  it("leaves anything else and a blank neutral", () => {
    expect(dispositionDot("Neutral")).toBe("bg-text-faint");
    expect(dispositionDot("")).toBe("bg-text-faint");
  });
});

describe("rarityClass and isCommon", () => {
  it("colours rarities from legendary down to common", () => {
    expect(rarityClass("Legendary")).toBe("text-accent-gold");
    expect(rarityClass("Sällsynt")).toBe("text-accent-blue");
    expect(rarityClass("Uncommon")).toBe("text-accent-green");
    expect(rarityClass("enchanted")).toBe("text-accent-green");
    expect(rarityClass("Förtrollad")).toBe("text-accent-green");
    expect(rarityClass("Common")).toBe("text-text-base");
    expect(rarityClass("")).toBe("text-text-base");
  });

  it("treats a blank, common or vanlig rarity as common", () => {
    expect(isCommon("")).toBe(true);
    expect(isCommon(" Common ")).toBe(true);
    expect(isCommon("Vanlig")).toBe(true);
    expect(isCommon("Uncommon")).toBe(false);
    expect(isCommon("Rare")).toBe(false);
    expect(isCommon("enchanted")).toBe(false);
  });
});

describe("playerSessionContent", () => {
  it("gives empty lists and texts and no tiers for an empty session", () => {
    const c = playerSessionContent({});
    expect(c.npcs).toEqual([]);
    expect(c.summary).toBe("");
    expect(c.hook).toBe("");
    expect([c.hasStory, c.hasScene, c.hasRewards, c.hasGains]).toEqual([false, false, false, false]);
  });

  it("reads the recap and follow-up from the session notes", () => {
    const c = playerSessionContent({ sessionNotes: { summary: "We won", followUp: "Next time" } });
    expect(c.summary).toBe("We won");
    expect(c.followUp).toBe("Next time");
    expect(c.hasStory).toBe(true);
    expect(c.hasGains).toBe(true);
    expect(c.hasRewards).toBe(false);
  });

  it("has a scene with places, npcs or encounters, and rewards with items or equipment", () => {
    expect(playerSessionContent({ encounters: [{ name: "Ambush", location: "", status: "completed" }] }).hasScene).toBe(true);
    const c = playerSessionContent({ equipment: [{ name: "Sword", type: "weapon", description: "", rarity: "" }] });
    expect(c.hasRewards).toBe(true);
    expect(c.hasGains).toBe(true);
    expect(c.hasScene).toBe(false);
  });

  it("counts the event log and turning points as gains without rewards", () => {
    expect(playerSessionContent({ eventLog: [{ text: "x", timestamp: "10:00" }] }).hasGains).toBe(true);
    expect(playerSessionContent({ turningPoints: [{ description: "d", consequence: "" }] }).hasRewards).toBe(false);
  });
});
