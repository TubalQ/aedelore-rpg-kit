import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// Föremål som DM gett ur förrådet låg på bladet,
// men spelarens kampanjsida sa "inga föremål", eftersom listan bara läste
// sessionskorten. Spelarvyn bär nu det karaktären håller, med förrådets namn.

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("player campaign view (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql } = await import("drizzle-orm");
  const { users, campaigns, campaignPlayers, characters, campaignItems } = await import("@/lib/db/schema");
  const { getPlayerCampaignView } = await import("./campaigns");
  let release: () => Promise<void> = async () => {};
  let dm: string;
  let player: string;
  let other: string;
  let campaignId: number;

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
  }, 600_000);
  beforeEach(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions RESTART IDENTITY CASCADE`);
    [{ id: dm }] = await db.insert(users).values({ name: "DM" }).returning({ id: users.id });
    [{ id: player }] = await db.insert(users).values({ name: "P" }).returning({ id: users.id });
    [{ id: other }] = await db.insert(users).values({ name: "O" }).returning({ id: users.id });
    [{ id: campaignId }] = await db.insert(campaigns).values({ userId: dm, name: "C" }).returning({ id: campaigns.id });
    await db.insert(campaignPlayers).values([{ campaignId, userId: player }, { campaignId, userId: other }]);
  });
  afterAll(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions RESTART IDENTITY CASCADE`);
    await release();
  });

  it("shows what the character holds, with the stash's current name, and nothing of another player's", async () => {
    const [{ id: stashId }] = await db
      .insert(campaignItems)
      .values({ campaignId, kind: "equipment", data: { name: "Ring of Now", type: "misc", rarity: "rare" } })
      .returning({ id: campaignItems.id });
    await db.insert(characters).values([
      {
        userId: player,
        campaignId,
        name: "Aria",
        data: {
          questItems: [{ name: "Old Map", description: "Torn" }],
          dmEquipment: [{ name: "Ring of Then", type: "misc", stashId }],
        },
      },
      { userId: other, campaignId, name: "Bo", data: { questItems: [{ name: "Secret Letter", description: "" }] } },
    ]);
    const view = await getPlayerCampaignView(campaignId, player);
    expect(view?.myCharacter?.held).toEqual({
      items: [{ name: "Old Map", description: "Torn" }],
      equipment: [{ name: "Ring of Now", type: "misc", rarity: "rare" }],
    });
  });

  it("gives empty lists for a character that holds nothing", async () => {
    await db.insert(characters).values({ userId: player, campaignId, name: "Aria", data: {} });
    const view = await getPlayerCampaignView(campaignId, player);
    expect(view?.myCharacter?.held).toEqual({ items: [], equipment: [] });
  });
});
