import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// Leaving a campaign one is not a member of got an English text without
// a code. It carries notCampaignMember, which the page shows in the player's
// language.

const who = vi.hoisted(() => ({ user: null as { id: string; isAdmin: boolean } | null }));
vi.mock("@/lib/auth/api-auth", () => ({
  sessionAuth: async () => (who.user ? { user: who.user } : null),
  apiAuth: async () => (who.user ? { user: who.user } : null),
}));

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("DELETE /api/campaigns/[id]/leave (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql } = await import("drizzle-orm");
  const { users, campaigns, campaignPlayers } = await import("@/lib/db/schema");
  const { DELETE } = await import("./route");

  let release: () => Promise<void> = async () => {};
  let player: string;
  let stranger: string;
  let campaignId: number;

  async function leave(as: string): Promise<{ status: number; body: Record<string, unknown> }> {
    who.user = { id: as, isAdmin: false };
    const res = await DELETE(new NextRequest(`http://test/api/campaigns/${campaignId}/leave`, { method: "DELETE" }), {
      params: Promise.resolve({ id: String(campaignId) }),
    });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  }

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
  }, 600_000);

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters RESTART IDENTITY CASCADE`);
    const [{ id: dm }, { id: p }, { id: s }] = await db.insert(users).values([{ name: "DM" }, { name: "Player" }, { name: "Stranger" }]).returning({ id: users.id });
    player = p;
    stranger = s;
    [{ id: campaignId }] = await db.insert(campaigns).values({ userId: dm, name: "C" }).returning({ id: campaigns.id });
    await db.insert(campaignPlayers).values({ campaignId, userId: player });
  });

  afterAll(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters RESTART IDENTITY CASCADE`);
    await release();
  });

  it("refuses someone who is not a member with the code notCampaignMember", async () => {
    const res = await leave(stranger);
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ code: "notCampaignMember" });
  });

  it("lets a member leave", async () => {
    expect(await leave(player)).toEqual({ status: 200, body: { success: true } });
  });
});
