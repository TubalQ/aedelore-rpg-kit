import { describe, expect, it } from "vitest";
import type { PlayerCampaignSummaryView } from "@/lib/db/queries/campaigns";
import type { PlayerSessionSummary } from "@/lib/session/player-view";
import { receivedLoot } from "./received";

type Held = NonNullable<PlayerCampaignSummaryView["myCharacter"]>["held"];
type Received = Partial<PlayerSessionSummary["received"]>;

/** A player view whose sessions handed the character `received` (summarizeSessionForPlayer has picked it). */
function view(sessions: Received[], held: Held | null): PlayerCampaignSummaryView {
  return {
    campaign: { id: 1, name: "C", description: null, dmName: null },
    party: [],
    myCharacter: held ? { id: 7, name: "Ari", xp: 0, xpSpent: 0, held } : null,
    sessions: sessions.map((r, i) => ({
      id: i + 1,
      sessionNumber: i + 1,
      title: null,
      date: null,
      status: "locked",
      state: "locked",
      data: null,
      shows: { readAloud: false, places: false, npcs: false, rewards: true },
      received: { items: r.items ?? [], equipment: r.equipment ?? [] },
    })),
  };
}

const item = (name: string, description = "") => ({ name, description, found: true, givenTo: ["Ari"], givenToMe: true });
const equipment = (name: string, type: "weapon" | "shield", rarity: "common" | "rare") => ({
  name, type, rarity, description: "", specialEffect: "", givenTo: ["Ari"], givenToMe: true,
});

describe("receivedLoot", () => {
  it("is empty without data", () => {
    expect(receivedLoot(undefined)).toEqual({ allItems: [], allEquipment: [] });
  });

  it("lists what each session gave this character, with its session", () => {
    const loot = receivedLoot(view([
      { items: [item("Key", "Old")], equipment: [equipment("Sword", "weapon", "rare")] },
      {},
      { items: [item("Map")] },
    ], null));
    expect(loot.allItems).toEqual([
      { name: "Key", description: "Old", givenTo: ["Ari"], sessionNumber: 1 },
      { name: "Map", description: "", givenTo: ["Ari"], sessionNumber: 3 },
    ]);
    expect(loot.allEquipment).toEqual([{ name: "Sword", type: "weapon", rarity: "rare", givenTo: ["Ari"], sessionNumber: 1 }]);
  });

  it("adds what the character holds that no session gave, without a session", () => {
    const loot = receivedLoot(view(
      [{ items: [item("Key")] }],
      {
        items: [{ name: "Key", description: "" }, { name: "Ring", description: "Gold" }],
        equipment: [{ name: "Shield", type: "shield", rarity: null }],
      },
    ));
    expect(loot.allItems.map((it) => [it.name, it.sessionNumber])).toEqual([["Key", 1], ["Ring", null]]);
    expect(loot.allEquipment).toEqual([{ name: "Shield", type: "shield", rarity: "common", givenTo: undefined, sessionNumber: null }]);
  });

  it("does not list an equipped DM copy of equipment a session gave", () => {
    const loot = receivedLoot(view(
      [{ equipment: [equipment("Sword", "weapon", "rare")] }],
      { items: [], equipment: [{ name: "Sword (DM)", type: "weapon", rarity: "rare" }] },
    ));
    expect(loot.allEquipment.map((eq) => eq.name)).toEqual(["Sword"]);
  });
});
