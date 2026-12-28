import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// PATCH /api/campaigns/[id]/stash/[stashId]/shop: the campaign's DM sets a
// piece of DM equipment's price, stock and tick in the custom shop; a player
// and another DM get 404, and a body with a field the route does not know
// gets 400.

const who = vi.hoisted(() => ({ user: null as { id: string; isAdmin: boolean } | null }));
vi.mock("@/lib/auth/api-auth", () => ({
  sessionAuth: async () => (who.user ? { user: who.user } : null),
  apiAuth: async () => (who.user ? { user: who.user } : null),
}));

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("PATCH /api/campaigns/[id]/stash/[stashId]/shop (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql } = await import("drizzle-orm");
  const { users, campaigns, campaignPlayers, campaignItems } = await import("@/lib/db/schema");
  const { PATCH } = await import("./route");

  let release: () => Promise<void> = async () => {};
  let dm: string;
  let player: string;
  let otherDm: string;
  let campaignId: number;
  let stashId: number;

  async function patch(as: string, body: Record<string, unknown>): Promise<{ status: number; body: Record<string, unknown> }> {
    who.user = { id: as, isAdmin: false };
    const req = new NextRequest(`http://test/api/campaigns/${campaignId}/stash/${stashId}/shop`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const res = await PATCH(req, { params: Promise.resolve({ id: String(campaignId), stashId: String(stashId) }) });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  }

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
  }, 600_000);

  const truncate = () => db.execute(sql`TRUNCATE users, campaigns, characters, campaign_players, campaign_items RESTART IDENTITY CASCADE`);

  beforeEach(async () => {
    await truncate();
    [{ id: dm }, { id: player }, { id: otherDm }] = await db.insert(users).values([{ name: "DM" }, { name: "Player" }, { name: "Other" }]).returning({ id: users.id });
    [{ id: campaignId }] = await db.insert(campaigns).values({ userId: dm, name: "C" }).returning({ id: campaigns.id });
    await db.insert(campaigns).values({ userId: otherDm, name: "D" });
    await db.insert(campaignPlayers).values({ campaignId, userId: player });
    [{ id: stashId }] = await db.insert(campaignItems).values({ campaignId, kind: "equipment", data: { name: "Ringen", type: "misc" } }).returning({ id: campaignItems.id });
  });

  afterAll(async () => {
    await truncate();
    await release();
  });

  it("lets the DM set the price, stock and tick", async () => {
    expect(await patch(dm, { price: "1 gp 5 sp", stock: 3, included: true })).toEqual({ status: 200, body: { price: "1 gp 5 sp", stock: 3, included: true } });
  });

  it("gives a player and another DM 404", async () => {
    expect((await patch(player, { stock: 3 })).status).toBe(404);
    expect((await patch(otherDm, { stock: 3 })).status).toBe(404);
  });

  it("refuses an unknown field and a tick without a price", async () => {
    expect((await patch(dm, { stock: 3, owner: "me" })).status).toBe(400);
    expect(await patch(dm, { included: true })).toMatchObject({ status: 400, body: { code: "shopNeedsPrice" } });
  });
});
