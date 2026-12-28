import { describe, it, expect } from "vitest";
import { CampaignBoxActionSchema, CreateCampaignSchema, JoinCampaignSchema } from "./campaign";
import { CharacterNameSchema } from "./character";

// The forms check these first with their own translated texts, so a
// schema's message reaches only API and MCP clients, which read English
// (rule 4). They were Swedish, and an English player saw "name: Karaktärsnamn krävs".
describe("the required-field messages", () => {
  it("are English", () => {
    const first = (r: { success: boolean; error?: { issues: { message: string }[] } }): string | undefined => r.error?.issues[0].message;
    expect(first(CharacterNameSchema.safeParse("  "))).toBe("Character name is required");
    expect(first(CreateCampaignSchema.safeParse({ name: "" }))).toBe("Campaign name is required");
    expect(first(JoinCampaignSchema.safeParse({ shareCode: "" }))).toBe("Share code is required");
  });
});

describe("CampaignBoxActionSchema", () => {
  it("godkänner add quest", () => {
    const r = CampaignBoxActionSchema.safeParse({
      action: "add",
      item: { kind: "quest", quest: { name: "Brev", description: "..." } },
    });
    expect(r.success).toBe(true);
  });

  it("godkänner add equipment", () => {
    const r = CampaignBoxActionSchema.safeParse({
      action: "add",
      item: { kind: "equipment", equipment: { name: "Svärd", type: "weapon", damage: "1d8" } },
    });
    expect(r.success).toBe(true);
  });

  it("godkänner remove + handout", () => {
    expect(CampaignBoxActionSchema.safeParse({ action: "remove", id: 3 }).success).toBe(true);
    expect(CampaignBoxActionSchema.safeParse({ action: "handout", id: 3, characterId: 7 }).success).toBe(true);
  });

  it("avvisar trasig input (fel kind, saknad payload, negativa id)", () => {
    expect(CampaignBoxActionSchema.safeParse({ action: "add", item: { kind: "quest" } }).success).toBe(false);
    expect(CampaignBoxActionSchema.safeParse({ action: "handout", id: -1, characterId: 7 }).success).toBe(false);
    expect(CampaignBoxActionSchema.safeParse({ action: "bogus" }).success).toBe(false);
  });
});
