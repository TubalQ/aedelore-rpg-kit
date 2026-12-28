import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// GET /api/campaigns gave every player the campaign's invite
// code, and the page only hid it. The code is the DM's alone.

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("campaign list and the invite code (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql } = await import("drizzle-orm");
  const { users, campaigns, campaignPlayers } = await import("@/lib/db/schema");
  const { getCampaignsByUser } = await import("./campaigns");
  let release: () => Promise<void> = async () => {};
  let dm: string;
  let player: string;
  let campaignId: number;

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
  }, 600_000);
  beforeEach(async () => {
    await db.execute(sql`TRUNCATE users, campaigns RESTART IDENTITY CASCADE`);
    [{ id: dm }] = await db.insert(users).values({ name: "DM" }).returning({ id: users.id });
    [{ id: player }] = await db.insert(users).values({ name: "P" }).returning({ id: users.id });
    [{ id: campaignId }] = await db
      .insert(campaigns)
      .values({ userId: dm, name: "C", shareCode: "ABCD1234" })
      .returning({ id: campaigns.id });
    await db.insert(campaignPlayers).values({ campaignId, userId: player });
  });
  afterAll(async () => {
    await db.execute(sql`TRUNCATE users, campaigns RESTART IDENTITY CASCADE`);
    await release();
  });

  it("gives the DM the code", async () => {
    const [row] = await getCampaignsByUser(dm);
    expect(row).toMatchObject({ id: campaignId, role: "dm", shareCode: "ABCD1234" });
  });

  it("gives a player the campaign without the code", async () => {
    const [row] = await getCampaignsByUser(player);
    expect(row).toMatchObject({ id: campaignId, role: "player", shareCode: null });
    expect(JSON.stringify(row)).not.toContain("ABCD1234");
  });
});
