import { beforeAll, beforeEach, afterAll, describe, expect, it } from "vitest";

// A session locked while an edit or a stash placement is under way must
// not be written to, and the edit's stash write-through must not commit.
// A stash entry gone while the only session placing it sat in the
// trash. The restored session keeps its card, and the next save links it to
// a new entry. The delete itself refuses such an entry: the check
// counts sessions and characters in the trash, and runs with the delete in
// one transaction under the entry and session locks. A hand-over to a
// character holds its entry in its own transaction, so it and a delete of
// the entry take turns.
//
// Same setup as give-items.db.test.ts: an empty throwaway database with the
// app's schema, skipped unless TEST_DATABASE_URL is set.

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("stash and session locks (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql, eq } = await import("drizzle-orm");
  const { users, campaigns, campaignItems, characters, gameSessions } = await import("@/lib/db/schema");
  const { holdInTransaction, waitForRowLockWaiters } = await import("@/lib/db/test-database-lock");
  const stash = await import("./stash");
  const sessions = await import("./sessions");
  const chars = await import("./characters");

  let dm: string;
  let campaignId: number;
  let sessionId: number;
  let letter: number;
  let release: () => Promise<void> = async () => {};

  const count = async () => {
    const [{ n }] = Array.from(await db.execute(sql`SELECT count(*)::int AS n FROM campaign_items`)) as { n: number }[];
    return n;
  };
  const sessionData = async () => {
    const [row] = await db.select({ data: gameSessions.data }).from(gameSessions).where(eq(gameSessions.id, sessionId));
    return row.data as { items?: { name: string; stashId?: number | null }[] };
  };

  // Locks the session in a transaction that stays open until the returned
  // function is called, so a concurrent edit has to wait for it.
  const lockInOpenTransaction = async (): Promise<() => Promise<void>> => {
    let commit: () => void = () => {};
    let locked: () => void = () => {};
    const isLocked = new Promise<void>((r) => (locked = r));
    const done = db.transaction(async (tx) => {
      await tx.update(gameSessions).set({ status: "locked" }).where(eq(gameSessions.id, sessionId));
      locked();
      await new Promise<void>((r) => (commit = r));
    });
    await isLocked;
    return async () => {
      commit();
      await done;
    };
  };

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
    [{ id: letter }] = await db
      .insert(campaignItems)
      .values({ campaignId, kind: "quest", data: { name: "Brev", description: "Hertigen är förrädaren" } })
      .returning({ id: campaignItems.id });
  });

  afterAll(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions RESTART IDENTITY CASCADE`);
    await release();
  });

  it("an edit that waits on a lock does not save, and creates no stash entry", async () => {
    const commitLock = await lockInOpenTransaction();
    const edit = sessions.updateSession(sessionId, dm, { data: { items: [{ name: "Karta", description: "" }] } });
    await new Promise((r) => setTimeout(r, 200));
    await commitLock();

    expect(await edit).toBeNull();
    expect(await count()).toBe(1);
    expect((await sessionData()).items ?? []).toHaveLength(0);
  });

  it("a placement racing a lock is refused", async () => {
    const commitLock = await lockInOpenTransaction();
    const place = stash.placeStashEntry(campaignId, letter, {
      sessionId,
      plannedLocation: "",
      day: null,
      time: null,
      notes: "",
    });
    await new Promise((r) => setTimeout(r, 200));
    await commitLock();

    // The read before the write may see the session unlocked; the write itself
    // must not land.
    expect(await place).toBe("locked");
    expect((await sessionData()).items ?? []).toHaveLength(0);
  });

  it("a card whose entry was deleted while its session was in the trash survives the restore", async () => {
    expect(
      await stash.placeStashEntry(campaignId, letter, { sessionId, plannedLocation: "", day: null, time: null, notes: "" }),
    ).toBe("placed");
    expect(await sessions.softDeleteSession(sessionId, dm)).toBe(true);
    // The delete refuses it now; an entry deleted before that is gone all the same.
    expect(await stash.deleteStashEntry(campaignId, letter)).toBe("in_use");
    await db.delete(campaignItems).where(eq(campaignItems.id, letter));
    expect(await sessions.restoreSession(sessionId, dm)).toBeTruthy();

    const [restored] = (await sessionData()).items ?? [];
    expect(restored).toMatchObject({ name: "Brev", stashId: letter });

    // The next save gives the card a new entry with its own content.
    const saved = await sessions.updateSession(sessionId, dm, { data: { items: [restored] } });
    const card = (saved?.session.data as { items: { stashId: number }[] }).items[0];
    expect(card.stashId).not.toBe(letter);
    const [entry] = await db.select({ data: campaignItems.data }).from(campaignItems).where(eq(campaignItems.id, card.stashId));
    expect(entry.data).toMatchObject({ name: "Brev", description: "Hertigen är förrädaren" });
  });

  it("an entry placed in a trashed session, or held by a trashed character, is in use, whatever its kind", async () => {
    const add = async (kind: "npc" | "equipment" | "quest", name: string): Promise<number> =>
      (await db.insert(campaignItems).values({ campaignId, kind, data: { name, description: "" } }).returning({ id: campaignItems.id }))[0].id;
    const npc = await add("npc", "Oda");
    const sword = await add("equipment", "Svärd");
    const ring = await add("quest", "Ring");
    const unused = await add("quest", "Ingen");
    await db
      .update(gameSessions)
      .set({ data: { items: [{ name: "Brev", stashId: letter }], npcs: [{ name: "Oda", stashId: npc }], equipment: [{ name: "Svärd", stashId: sword }] }, deletedAt: new Date() })
      .where(eq(gameSessions.id, sessionId));
    await db.insert(characters).values({ userId: dm, campaignId, name: "Bo", data: { questItemsArchived: [{ name: "Ring", stashId: ring }] }, deletedAt: new Date() });

    for (const id of [letter, npc, sword, ring]) expect(await stash.deleteStashEntry(campaignId, id)).toBe("in_use");
    expect(await stash.deleteStashEntry(campaignId, unused)).toBe("deleted");
    expect(await stash.deleteStashEntry(campaignId, unused)).toBe("not_found");
    expect(await count()).toBe(4);
  });

  it("a delete waits for a save that places the entry, and then sees the placement", async () => {
    const save = await holdInTransaction(async (tx) => {
      await tx.select({ id: gameSessions.id }).from(gameSessions).where(eq(gameSessions.id, sessionId)).for("update");
      await tx.update(gameSessions).set({ data: { items: [{ name: "Brev", description: "", stashId: letter }] } }).where(eq(gameSessions.id, sessionId));
    });
    const deleting = stash.deleteStashEntry(campaignId, letter);
    await waitForRowLockWaiters(url, 1);
    await save.commit();

    expect(await deleting).toBe("in_use");
    expect(await count()).toBe(1);
  });

  it("a save locks the entries of its item cards before its own session, the lock order of a delete", async () => {
    // Another path holds the entry first, as a delete does.
    const other = await holdInTransaction(async (tx) => {
      await tx.select({ id: campaignItems.id }).from(campaignItems).where(eq(campaignItems.id, letter)).for("update");
    });
    const saving = sessions.updateSession(sessionId, dm, { data: { items: [{ stashId: letter, name: "Brev", description: "Hertigen är oskyldig" }] } });
    await waitForRowLockWaiters(url, 1);
    // The save waits for the entry and has not locked its session, so the
    // other path can still take the session: before, the save held the
    // session and waited for the entry, and a delete holding the entry and
    // waiting for the session was a deadlock.
    await other.tx.execute(sql`SELECT id FROM game_sessions WHERE id = ${sessionId} FOR SHARE NOWAIT`);
    await other.commit();

    const saved = await saving;
    expect((saved?.session.data as { items: { stashId: number }[] }).items[0].stashId).toBe(letter);
    const [entry] = await db.select({ data: campaignItems.data }).from(campaignItems).where(eq(campaignItems.id, letter));
    expect(entry.data).toMatchObject({ description: "Hertigen är oskyldig" });
  });

  describe("a hand-over and a delete of its entry at the same time", () => {
    let bo: number;
    const giveLetter = () => chars.dmGiveItem(bo, dm, campaignId, { name: "Brev", description: "Hertigen är förrädaren", stashId: letter });
    const held = async () => {
      const [row] = await db.select({ data: characters.data }).from(characters).where(eq(characters.id, bo));
      return ((row.data.questItems ?? []) as { stashId: number }[]).map((q) => q.stashId);
    };

    beforeEach(async () => {
      [{ id: bo }] = await db.insert(characters).values({ userId: dm, campaignId, name: "Bo", data: {} }).returning({ id: characters.id });
    });

    it("a hand-over that waits for a delete of its entry gives nothing", async () => {
      // A delete under way: it holds the entry and has removed it, not yet committed.
      const deleting = await holdInTransaction(async (tx) => {
        await tx.select({ id: campaignItems.id }).from(campaignItems).where(eq(campaignItems.id, letter)).for("update");
        await tx.delete(campaignItems).where(eq(campaignItems.id, letter));
      });
      // The hand-over looks the entry up before the delete commits, and waits for it.
      const giving = giveLetter();
      await waitForRowLockWaiters(url, 1);
      await deleting.commit();

      expect(await giving).toBeNull();
      expect(await held()).toEqual([]);
      expect(await count()).toBe(0);
    });

    it("a delete during a hand-over waits for it, and then finds the entry held", async () => {
      // Hold the character, so the hand-over stops after it has taken the entry.
      const holder = await holdInTransaction(async (tx) => {
        await tx.select({ id: characters.id }).from(characters).where(eq(characters.id, bo)).for("update");
      });
      const giving = giveLetter();
      await waitForRowLockWaiters(url, 1);
      const deleting = stash.deleteStashEntry(campaignId, letter);
      // The delete waits for the hand-over's hold on the entry.
      await waitForRowLockWaiters(url, 2);
      await holder.commit();

      expect(await giving).toBeTruthy();
      expect(await deleting).toBe("in_use");
      expect(await held()).toEqual([letter]);
      expect(await count()).toBe(1);
    });
  });
});
