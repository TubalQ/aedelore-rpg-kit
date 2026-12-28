import { describe, expect, it } from "vitest";
import type { StashEntry, StashKind } from "@/lib/schemas/stash";
import { pickableAgain, pickableAsCard, pickedCard } from "./pick";

const entry = (kind: StashKind, data: Record<string, unknown>): StashEntry => ({
  id: 4, kind, data, sortOrder: 0, createdAt: "", updatedAt: "", placements: [], holders: [], uses: [], links: [], inTrash: false, shop: null,
});

describe("taking a stash entry into the session", () => {
  it("makes an NPC card with the entry's shared fields and id", () => {
    expect(pickedCard(entry("npc", { name: "Ferryman", role: "Guide", description: "Paid in silver" }))).toEqual({
      kind: "npc",
      init: { name: "Ferryman", role: "Guide", description: "Paid in silver", stashId: 4 },
    });
  });

  it("makes an item card and an equipment card as before", () => {
    expect(pickedCard(entry("quest", { name: "Map", description: "Old" }))).toEqual({ kind: "item", init: { name: "Map", description: "Old", stashId: 4 } });
    expect(pickedCard(entry("equipment", { name: "Blade", type: "weapon" }))).toEqual({ kind: "equipment", init: { name: "Blade", type: "weapon", stashId: 4 } });
  });

  it("never makes a card of an enemy template (it goes into an encounter)", () => {
    const template = entry("enemy", { name: "Sentry", maxHp: 12 });
    expect(pickableAsCard(template)).toBe(false);
    expect(pickedCard(template)).toBeNull();
    expect(pickableAsCard(entry("npc", { name: "Ferryman" }))).toBe(true);
  });

  it("offers an NPC again in a session that has it, an item or equipment only once", () => {
    expect(pickableAgain("npc")).toBe(true);
    expect(pickableAgain("quest")).toBe(false);
    expect(pickableAgain("equipment")).toBe(false);
  });
});
