import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// A player who tries to unlock a step the DM holds got an English text
// without a code. The refusal carries the code unlockDmOnly, which the page
// shows in the player's language.

const who = vi.hoisted(() => ({ user: null as { id: string; isAdmin: boolean } | null }));
vi.mock("@/lib/auth/api-auth", () => ({
  sessionAuth: async () => (who.user ? { user: who.user } : null),
  apiAuth: async () => (who.user ? { user: who.user } : null),
}));

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("POST /api/characters/[id]/lock (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql } = await import("drizzle-orm");
  const { users, campaigns, campaignPlayers, characters } = await import("@/lib/db/schema");
  const { POST } = await import("./route");

  let release: () => Promise<void> = async () => {};
  let player: string;
  let campaignId: number;

  async function lock(id: number, locked: boolean): Promise<{ status: number; body: Record<string, unknown> }> {
    who.user = { id: player, isAdmin: false };
    const req = new NextRequest(`http://test/api/characters/${id}/lock`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ step: "raceClass", locked }),
    });
    const res = await POST(req, { params: Promise.resolve({ id: String(id) }) });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  }

  const addCharacter = async (campaign: number | null, locksDmHeld = false): Promise<number> =>
    (await db.insert(characters).values({ userId: player, campaignId: campaign, name: "Aria", data: {}, raceClassLocked: true, locksDmHeld }).returning({ id: characters.id }))[0].id;

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
  }, 600_000);

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters RESTART IDENTITY CASCADE`);
    const [{ id: dm }, { id: p }] = await db.insert(users).values([{ name: "DM" }, { name: "Player" }]).returning({ id: users.id });
    player = p;
    [{ id: campaignId }] = await db.insert(campaigns).values({ userId: dm, name: "C" }).returning({ id: campaigns.id });
    await db.insert(campaignPlayers).values({ campaignId, userId: player });
  });

  afterAll(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters RESTART IDENTITY CASCADE`);
    await release();
  });

  it("refuses the player an unlock in a campaign with the code unlockDmOnly", async () => {
    const res = await lock(await addCharacter(campaignId), false);
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: "unlockDmOnly" });
  });

  it("refuses it with the same code for locks the DM still holds after the character left", async () => {
    const res = await lock(await addCharacter(null, true), false);
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: "unlockDmOnly" });
  });

  it("lets the player unlock outside a campaign", async () => {
    const res = await lock(await addCharacter(null), false);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ raceClassLocked: false });
  });
});
