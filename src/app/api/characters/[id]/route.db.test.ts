import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// Renaming through PUT /api/characters/[id]: outside a campaign
// the owner renames, inside one only the campaign's DM. The refusals carry a
// code the page shows in the player's language, the name's limits are the
// schema's, and the campaign's sessions show the new name at once.
// Moving a character out of its campaign, or a second one into it, is refused
// with a code too.

const who = vi.hoisted(() => ({ user: null as { id: string; isAdmin: boolean } | null }));
vi.mock("@/lib/auth/api-auth", () => ({
  sessionAuth: async () => (who.user ? { user: who.user } : null),
  apiAuth: async () => (who.user ? { user: who.user } : null),
}));

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("PUT /api/characters/[id] renames and refusals (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { eq, sql } = await import("drizzle-orm");
  const { users, campaigns, campaignPlayers, characters, gameSessions } = await import("@/lib/db/schema");
  const { SessionDataSchema } = await import("@/lib/schemas/session");
  const { sanitizeDataPatch } = await import("@/lib/schemas/tolerant");
  const sessions = await import("@/lib/db/queries/sessions");
  const { PUT } = await import("./route");
  const sessionRoute = await import("@/app/api/sessions/[id]/route");

  let release: () => Promise<void> = async () => {};
  let dm: string;
  let player: string;
  let campaignId: number;

  const addCharacter = async (userId: string, name: string, campaign: number | null): Promise<number> =>
    (await db.insert(characters).values({ userId, campaignId: campaign, name, data: {} }).returning({ id: characters.id }))[0].id;

  const nameOf = async (id: number): Promise<string> =>
    (await db.select({ name: characters.name }).from(characters).where(eq(characters.id, id)))[0].name;

  async function put(as: string, id: number, body: Record<string, unknown>): Promise<{ status: number; body: Record<string, unknown> }> {
    who.user = { id: as, isAdmin: false };
    const req = new NextRequest(`http://test/api/characters/${id}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const res = await PUT(req, { params: Promise.resolve({ id: String(id) }) });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  }

  const rename = (as: string, id: number, name: unknown): Promise<{ status: number; body: Record<string, unknown> }> => put(as, id, { name });

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
  }, 600_000);

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions RESTART IDENTITY CASCADE`);
    [{ id: dm }, { id: player }] = await db.insert(users).values([{ name: "DM" }, { name: "Player" }]).returning({ id: users.id });
    [{ id: campaignId }] = await db.insert(campaigns).values({ userId: dm, name: "C" }).returning({ id: campaigns.id });
    await db.insert(campaignPlayers).values({ campaignId, userId: player });
  });

  afterAll(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions RESTART IDENTITY CASCADE`);
    await release();
  });

  it("the owner renames a character in no campaign, stored without surrounding spaces", async () => {
    const id = await addCharacter(player, "Bo", null);
    const res = await rename(player, id, "  Bosse ");
    expect(res.status).toBe(200);
    expect(res.body.name).toBe("Bosse");
    expect(await nameOf(id)).toBe("Bosse");
  });

  it("refuses the owner inside a campaign with a code, and leaves the name", async () => {
    const id = await addCharacter(player, "Aria", campaignId);
    const res = await rename(player, id, "Cora");
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: "renameDmOnly" });
    expect(await nameOf(id)).toBe("Aria");
    // Sending the name it has is no rename.
    expect((await rename(player, id, "Aria")).status).toBe(200);
  });

  it("an older name stored with surrounding spaces, sent back trimmed, is no rename for the owner", async () => {
    const id = await addCharacter(player, " Aria ", campaignId);
    expect((await rename(player, id, "Aria")).status).toBe(200);
    const res = await rename(player, id, "Cora");
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: "renameDmOnly" });
  });

  it("refuses the DM a name another live character in the campaign has, with the name as a param", async () => {
    const id = await addCharacter(player, "Aria", campaignId);
    await addCharacter(dm, "Bo", campaignId);
    const res = await rename(dm, id, " bo ");
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "nameTaken", params: { name: "bo" } });
    expect(await nameOf(id)).toBe("Aria");
  });

  it("refuses what the schema refuses: empty, only spaces, reserved, too long", async () => {
    const id = await addCharacter(player, "Bo", null);
    for (const name of ["", "   ", "dm", " All ", "x".repeat(101)]) {
      expect((await rename(player, id, name)).status).toBe(400);
    }
    expect((await rename(player, id, "x".repeat(100))).status).toBe(200);
  });

  it("refuses moving a character out of its campaign with a code the page shows in the player's language", async () => {
    const id = await addCharacter(player, "Aria", campaignId);
    const res = await put(player, id, { campaignId: null });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "leaveCampaignFirst" });
  });

  it("refuses a second character in the same campaign with the code onePerCampaign", async () => {
    await addCharacter(player, "Aria", campaignId);
    const second = await addCharacter(player, "Bo", null);
    const res = await put(player, second, { campaignId });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "onePerCampaign" });
  });

  it("the DM's rename shows in the session at once, in what is shared with and given to the character", async () => {
    const id = await addCharacter(player, "Aria", campaignId);
    const sessionId = (await sessions.createSession(dm, campaignId, {}, { started: true }))!.id;
    const patch = sanitizeDataPatch(SessionDataSchema, {
      npcs: [{ name: "Contact", status: "used", visibleTo: ["Aria"] }],
      items: [{ name: "Map", givenTo: ["Aria"], visibleTo: "dm" }],
    });
    if (!patch.ok) throw new Error("bad session data");
    await sessions.updateSession(sessionId, dm, { data: patch.patch });
    // Aria holds the Map: the card's holders are read from the characters.
    const [{ data: stored }] = await db.select({ data: gameSessions.data }).from(gameSessions).where(eq(gameSessions.id, sessionId));
    const [map] = (stored as { items: { stashId: number }[] }).items;
    await db.update(characters).set({ data: { questItems: [{ name: "Map", description: "", stashId: map.stashId }] } }).where(eq(characters.id, id));

    const res = await rename(dm, id, "Aria the Bold");
    expect(res.status).toBe(200);

    who.user = { id: dm, isAdmin: false };
    const got = await sessionRoute.GET(new NextRequest(`http://test/api/sessions/${sessionId}`), { params: Promise.resolve({ id: String(sessionId) }) });
    const data = ((await got.json()) as { data: { npcs: { visibleTo: unknown }[]; items: { givenTo: string[]; givenToRefs: { id: number; name: string }[] }[] } }).data;
    expect(data.npcs[0].visibleTo).toEqual(["Aria the Bold"]);
    expect(data.items[0].givenTo).toEqual(["Aria the Bold"]);
    expect(data.items[0].givenToRefs).toEqual([{ id, name: "Aria the Bold" }]);
  });
});
