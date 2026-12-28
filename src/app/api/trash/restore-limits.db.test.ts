import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// The count limits counted only live rows, so a script could
// create, trash and create again without end, and trash, create and restore
// left more live rows than the limit. A create now counts the trash, and a
// restore from the trash checks that the live rows stay under the limit.

const who = vi.hoisted(() => ({ user: null as { id: string; isAdmin: boolean } | null }));
vi.mock("@/lib/auth/api-auth", () => ({
  sessionAuth: async () => (who.user ? { user: who.user } : null),
  apiAuth: async () => (who.user ? { user: who.user } : null),
}));

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("limits with the trash (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql } = await import("drizzle-orm");
  const { users, campaigns, characters, gameSessions } = await import("@/lib/db/schema");
  const { setSettings, DEFAULT_LIMITS } = await import("@/lib/db/queries/app-settings");
  const createCharacter = await import("@/app/api/characters/route");
  const character = await import("@/app/api/characters/[id]/route");
  const trashedCharacter = await import("./characters/[id]/route");
  const trashedSession = await import("./sessions/[id]/route");

  let release: () => Promise<void> = async () => {};
  let me: string;

  const call = async (
    handler: (req: NextRequest, ctx: { params: Promise<{ id: string }> }) => Promise<Response>,
    method: string,
    id: number,
  ): Promise<{ status: number; body: unknown }> => {
    const res = await handler(new NextRequest(`http://test/${id}`, { method }), { params: Promise.resolve({ id: String(id) }) });
    return { status: res.status, body: res.status === 204 ? null : await res.json() };
  };
  const create = async (name: string): Promise<{ status: number; body: Record<string, unknown> }> => {
    const res = await createCharacter.POST(
      new NextRequest("http://test/api/characters", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) }),
      undefined,
    );
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
  }, 600_000);

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions, app_settings RESTART IDENTITY CASCADE`);
    [{ id: me }] = await db.insert(users).values({ name: "Me" }).returning({ id: users.id });
    who.user = { id: me, isAdmin: false };
  });

  afterAll(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions, app_settings RESTART IDENTITY CASCADE`);
    await release();
  });

  it("a character in the trash takes its place under the limit until it is deleted for good", async () => {
    await setSettings({ limits: { ...DEFAULT_LIMITS, charactersPerUser: 2 } });
    const a = await create("A");
    expect(a.status).toBe(201);
    expect((await create("B")).status).toBe(201);
    expect((await call(character.DELETE, "DELETE", Number(a.body.id))).status).toBe(200);

    const refused = await create("C");
    expect(refused).toMatchObject({ status: 409, body: { code: "tooManyCharacters", params: { max: 2 } } });

    expect((await call(trashedCharacter.DELETE, "DELETE", Number(a.body.id))).status).toBe(204);
    expect((await create("C")).status).toBe(201);
  });

  it("a restore that would leave more live characters than the limit is refused, and the row stays in the trash", async () => {
    await setSettings({ limits: { ...DEFAULT_LIMITS, charactersPerUser: 2 } });
    // An older account: two live and one in the trash.
    const [, y, z] = await db
      .insert(characters)
      .values([
        { userId: me, name: "X", data: {} },
        { userId: me, name: "Y", data: {} },
        { userId: me, name: "Z", data: {}, deletedAt: new Date() },
      ])
      .returning({ id: characters.id });
    expect(await call(trashedCharacter.POST, "POST", z.id)).toMatchObject({ status: 409, body: { code: "restoreOverLimit", params: { max: 2 } } });
    const [{ n }] = Array.from(await db.execute(sql`SELECT count(*)::int AS n FROM characters WHERE deleted_at IS NOT NULL`)) as { n: number }[];
    expect(n).toBe(1);

    expect((await call(character.DELETE, "DELETE", y.id)).status).toBe(200);
    expect((await call(trashedCharacter.POST, "POST", z.id)).status).toBe(200);
  });

  it("a session is restored only while its campaign has room for it live", async () => {
    await setSettings({ limits: { ...DEFAULT_LIMITS, sessionsPerCampaign: 1 } });
    const [{ id: campaignId }] = await db.insert(campaigns).values({ userId: me, name: "K" }).returning({ id: campaigns.id });
    const [live, trashed] = await db
      .insert(gameSessions)
      .values([
        { campaignId, userId: me, sessionNumber: 1, data: {} },
        { campaignId, userId: me, sessionNumber: 2, data: {}, deletedAt: new Date() },
      ])
      .returning({ id: gameSessions.id });
    expect(await call(trashedSession.POST, "POST", trashed.id)).toMatchObject({ status: 409, body: { code: "restoreOverLimit", params: { max: 1 } } });
    // Not the user's session in the trash: 404 as before.
    expect((await call(trashedSession.POST, "POST", live.id)).status).toBe(404);
    expect((await call(trashedSession.POST, "POST", 9999)).status).toBe(404);

    await db.execute(sql`UPDATE game_sessions SET deleted_at = now() WHERE id = ${live.id}`);
    expect((await call(trashedSession.POST, "POST", trashed.id)).status).toBe(200);
  });
});
