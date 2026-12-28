import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// The stash list said "Only in the stash" for an entry that only a
// session or character in the trash used, while the delete refused it
// (deleteStashEntry counts the trash). The list now says the trash
// uses it, by the same rule as the delete.
//
// Same setup as give-items.db.test.ts: an empty throwaway database with the
// app's schema, skipped unless TEST_DATABASE_URL is set.

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("the stash list and the trash (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql, eq } = await import("drizzle-orm");
  const { users, campaigns, campaignItems, characters, gameSessions } = await import("@/lib/db/schema");
  const stash = await import("./stash");

  let dm: string;
  let campaignId: number;
  let sessionId: number;
  let release: () => Promise<void> = async () => {};

  const add = async (kind: "npc" | "equipment" | "quest" | "place", name: string): Promise<number> =>
    (await db.insert(campaignItems).values({ campaignId, kind, data: { name, description: "" } }).returning({ id: campaignItems.id }))[0].id;
  const listed = async (id: number) => (await stash.listStash(campaignId)).find((e) => e.id === id)!;

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
    const [{ n }] = Array.from(await db.execute(sql`SELECT count(*)::int AS n FROM characters`)) as { n: number }[];
    if (n > 0) throw new Error("TEST_DATABASE_URL must point at an empty throwaway database");
  }, 600_000);

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions RESTART IDENTITY CASCADE`);
    [{ id: dm }] = await db.insert(users).values({ name: "DM" }).returning({ id: users.id });
    [{ id: campaignId }] = await db.insert(campaigns).values({ userId: dm, name: "Test" }).returning({ id: campaigns.id });
    [{ id: sessionId }] = await db
      .insert(gameSessions)
      .values({ campaignId, userId: dm, sessionNumber: 1, data: {} })
      .returning({ id: gameSessions.id });
  });

  afterAll(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions RESTART IDENTITY CASCADE`);
    await release();
  });

  it("marks what a trashed session places or links to, and a trashed character holds, as the delete counts it", async () => {
    const letter = await add("quest", "Brev");
    const npc = await add("npc", "Oda");
    const ferry = await add("place", "Färjläget");
    const ring = await add("quest", "Ring");
    const unused = await add("quest", "Ingen");
    await db
      .update(gameSessions)
      .set({
        data: {
          items: [{ name: "Brev", stashId: letter }],
          npcs: [{ name: "Oda", stashId: npc }],
          encounters: [{ name: "Bakhållet", location: "Färjläget", locationRef: { id: ferry, name: "Färjläget" } }],
        },
        deletedAt: new Date(),
      })
      .where(eq(gameSessions.id, sessionId));
    await db.insert(characters).values({ userId: dm, campaignId, name: "Bo", data: { questItemsArchived: [{ name: "Ring", stashId: ring }] }, deletedAt: new Date() });

    for (const id of [letter, npc, ferry, ring]) {
      const entry = await listed(id);
      // Nothing outside the trash uses it, which used to read as "only in the stash".
      expect(entry).toMatchObject({ placements: [], holders: [], links: [], inTrash: true });
      expect(await stash.deleteStashEntry(campaignId, id)).toBe("in_use");
    }
    expect((await listed(unused)).inTrash).toBe(false);
    expect(await stash.deleteStashEntry(campaignId, unused)).toBe("deleted");
  });

  it("is not in the trash once the session using it is restored", async () => {
    const letter = await add("quest", "Brev");
    await db.update(gameSessions).set({ data: { items: [{ name: "Brev", stashId: letter }] }, deletedAt: new Date() }).where(eq(gameSessions.id, sessionId));
    expect((await listed(letter)).inTrash).toBe(true);
    await db.update(gameSessions).set({ deletedAt: null }).where(eq(gameSessions.id, sessionId));
    expect(await listed(letter)).toMatchObject({ inTrash: false, placements: [expect.objectContaining({ sessionId })] });
  });
});
