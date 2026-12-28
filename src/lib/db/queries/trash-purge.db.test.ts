import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// The trash promised that rows stay until
// restored or deleted, so a trashed campaign stayed stored for ever. Now
// characters, campaigns and sessions go for good after limits.trashDays,
// through the trash page's own permanent deletes. The wiki trash stays.

const who = vi.hoisted(() => ({ user: null as { id: string; isAdmin: boolean } | null }));
vi.mock("@/lib/auth/api-auth", () => ({
  sessionAuth: async () => (who.user ? { user: who.user } : null),
  apiAuth: async () => (who.user ? { user: who.user } : null),
}));

const url = process.env.TEST_DATABASE_URL;
const DAY = 24 * 60 * 60 * 1000;

describe.skipIf(!url)("the trash purge (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { eq, sql } = await import("drizzle-orm");
  const { users, campaigns, campaignItems, campaignPlayers, characters, gameSessions, wikiBooks, wikiPages } = await import("@/lib/db/schema");
  const { setSettings, DEFAULT_LIMITS } = await import("@/lib/db/queries/app-settings");
  const { purgeTrash, purgeTrashHourly } = await import("./trash-purge");
  const { anonymizeUser } = await import("./users");
  const trashRoute = await import("@/app/api/trash/route");

  let release: () => Promise<void> = async () => {};
  let dm: string;
  let player: string;
  const now = new Date();
  const daysAgo = (n: number) => new Date(now.getTime() - n * DAY);

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
  }, 600_000);

  const truncate = () =>
    db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, campaign_players, game_sessions, wiki_books, app_settings RESTART IDENTITY CASCADE`);

  beforeEach(async () => {
    await truncate();
    [{ id: dm }, { id: player }] = await db.insert(users).values([{ name: "DM" }, { name: "Player" }]).returning({ id: users.id });
    who.user = { id: dm, isAdmin: false };
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });
  afterAll(async () => {
    await truncate();
    await release();
  });

  const exists = async (table: typeof characters | typeof campaigns | typeof gameSessions, id: number) =>
    (await db.select({ id: table.id }).from(table).where(eq(table.id, id))).length === 1;

  it("deletes for good what has been in the trash longer than the period, with the campaign's sessions, stash and members", async () => {
    const [old, live] = await db
      .insert(campaigns)
      .values([{ userId: dm, name: "Gone", deletedAt: daysAgo(40) }, { userId: dm, name: "Live" }])
      .returning({ id: campaigns.id });
    const [inOld, oldSession, recentSession] = await db
      .insert(gameSessions)
      .values([
        { campaignId: old.id, userId: dm, sessionNumber: 1, data: {}, deletedAt: daysAgo(40) },
        { campaignId: live.id, userId: dm, sessionNumber: 1, data: {}, deletedAt: daysAgo(31) },
        { campaignId: live.id, userId: dm, sessionNumber: 2, data: {}, deletedAt: daysAgo(5) },
      ])
      .returning({ id: gameSessions.id });
    await db.insert(campaignItems).values({ campaignId: old.id, kind: "quest", data: { name: "Key" } });
    await db.insert(campaignPlayers).values({ campaignId: old.id, userId: player });
    const [playersHero, oldChar, recentChar] = await db
      .insert(characters)
      .values([
        // A player's live character in the trashed campaign: it stays, outside the campaign.
        { userId: player, name: "Aria", campaignId: old.id, data: {} },
        { userId: dm, name: "Old", data: {}, deletedAt: daysAgo(31) },
        { userId: dm, name: "Recent", data: {}, deletedAt: daysAgo(29) },
      ])
      .returning({ id: characters.id });
    const [book] = await db.insert(wikiBooks).values({ slug: "b", title: "B" }).returning({ id: wikiBooks.id });
    await db.insert(wikiPages).values({ bookId: book.id, slug: "p", title: "P", deletedAt: daysAgo(100) });

    expect(await purgeTrash(now)).toEqual({ campaigns: 1, sessions: 1, characters: 1, chatMessages: 0 });

    expect(await exists(campaigns, old.id)).toBe(false);
    expect(await exists(gameSessions, inOld.id)).toBe(false);
    expect(await exists(gameSessions, oldSession.id)).toBe(false);
    expect(await exists(characters, oldChar.id)).toBe(false);
    expect(await db.select().from(campaignItems)).toEqual([]);
    expect(await db.select().from(campaignPlayers)).toEqual([]);
    const [hero] = await db.select({ campaignId: characters.campaignId, deletedAt: characters.deletedAt }).from(characters).where(eq(characters.id, playersHero.id));
    expect(hero).toEqual({ campaignId: null, deletedAt: null });
    // Inside the period, live, or in the wiki: untouched.
    expect(await exists(campaigns, live.id)).toBe(true);
    expect(await exists(gameSessions, recentSession.id)).toBe(true);
    expect(await exists(characters, recentChar.id)).toBe(true);
    expect(await db.select({ id: wikiPages.id }).from(wikiPages)).toHaveLength(1);
  });

  it("keeps a campaign with players whose DM deleted the account, with its sessions, until it can be handed over", async () => {
    const [withPlayers, alone] = await db
      .insert(campaigns)
      .values([{ userId: dm, name: "Group" }, { userId: dm, name: "Solo" }])
      .returning({ id: campaigns.id });
    const [kept] = await db
      .insert(gameSessions)
      .values({ campaignId: withPlayers.id, userId: dm, sessionNumber: 1, data: {}, deletedAt: daysAgo(40) })
      .returning({ id: gameSessions.id });
    await db.insert(campaignPlayers).values({ campaignId: withPlayers.id, userId: player });
    const [dmsOwn] = await db.insert(characters).values({ userId: dm, name: "Own", campaignId: withPlayers.id, data: {} }).returning({ id: characters.id });
    // Deleting the account puts the DM's campaigns and characters in the trash; then the period passes.
    await anonymizeUser(dm);
    await db.update(campaigns).set({ deletedAt: daysAgo(40) });
    await db.update(characters).set({ deletedAt: daysAgo(40) }).where(eq(characters.id, dmsOwn.id));

    expect(await purgeTrash(now)).toEqual({ campaigns: 1, sessions: 0, characters: 1, chatMessages: 0 });
    expect(await exists(campaigns, withPlayers.id)).toBe(true);
    expect(await exists(gameSessions, kept.id)).toBe(true);
    expect(await db.select({ userId: campaignPlayers.userId }).from(campaignPlayers)).toEqual([{ userId: player }]);
    // The campaign without players, and the deleted DM's own character, go as usual.
    expect(await exists(campaigns, alone.id)).toBe(false);
    expect(await exists(characters, dmsOwn.id)).toBe(false);

    // Once the players have left it, it goes too.
    await db.delete(campaignPlayers);
    expect(await purgeTrash(now)).toEqual({ campaigns: 1, sessions: 0, characters: 0, chatMessages: 0 });
    expect(await exists(gameSessions, kept.id)).toBe(false);
  });

  it("follows the period in app_settings, changed without a build", async () => {
    await db.insert(characters).values({ userId: dm, name: "Recent", data: {}, deletedAt: daysAgo(5) });
    expect(await purgeTrash(now)).toEqual({ campaigns: 0, sessions: 0, characters: 0, chatMessages: 0 });
    await setSettings({ limits: { ...DEFAULT_LIMITS, trashDays: 3 } });
    expect(await purgeTrash(now)).toEqual({ campaigns: 0, sessions: 0, characters: 1, chatMessages: 0 });
  });

  it("runs at most once an hour, and the trash list states the period", async () => {
    let clock = now.getTime() + 10 * 365 * DAY;
    vi.spyOn(Date, "now").mockImplementation(() => clock);
    const [first] = await db.insert(characters).values({ userId: dm, name: "A", data: {}, deletedAt: daysAgo(40) }).returning({ id: characters.id });
    await purgeTrashHourly();
    expect(await exists(characters, first.id)).toBe(false);

    const [second] = await db.insert(characters).values({ userId: dm, name: "B", data: {}, deletedAt: daysAgo(40) }).returning({ id: characters.id });
    clock += 30 * 60 * 1000;
    const res = await trashRoute.GET(new NextRequest("http://test/api/trash"), undefined);
    const body = (await res.json()) as { characters: { id: number }[]; trashDays: number };
    expect(body.trashDays).toBe(DEFAULT_LIMITS.trashDays);
    // Half an hour later the purge has not run again: the row is still listed.
    expect(body.characters.map((c) => c.id)).toEqual([second.id]);

    clock += 31 * 60 * 1000;
    const after = (await (await trashRoute.GET(new NextRequest("http://test/api/trash"), undefined)).json()) as { characters: unknown[] };
    expect(after.characters).toEqual([]);
  });
});
