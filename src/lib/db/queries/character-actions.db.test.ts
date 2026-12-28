import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { RulesDefinition } from "@/systems/types";

// The kernel of a player's character action
// against a real Postgres: who gets which refusal, that a row of another
// campaign is never locked, that the campaign is locked before any character
// (LOCK ORDER), and the data budget of the merge. Same setup as the other
// *.db.test.ts files.

const url = process.env.TEST_DATABASE_URL;
const KB = 1024;

describe.skipIf(!url)("the character action kernel (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql, eq } = await import("drizzle-orm");
  const { users, campaigns, characters } = await import("@/lib/db/schema");
  const { CodedHttpError } = await import("@/lib/api/http-error");
  const { holdInTransaction, waitForRowLockWaiters } = await import("@/lib/db/test-database-lock");
  const { lockCharacters, lockOwnCharacter, mergeCharacterData } = await import("./character-actions");
  const { restCharacter } = await import("./characters");
  const { setSettings, DEFAULT_LIMITS } = await import("@/lib/db/queries/app-settings");
  const { accountDataBytes } = await import("@/lib/api/data-budget");
  const { SYSTEMS } = await import("@/systems");

  let release: () => Promise<void> = async () => {};
  let dm: string;
  let p1: string;
  let p2: string;
  let campaignId: number;
  let otherCampaign: number;
  /** p1's character in the campaign. */
  let own: number;
  /** p2's character in the campaign. */
  let mate: number;
  /** p2's character in the other campaign. */
  let foreign: number;

  const code = async (p: Promise<unknown>): Promise<string> => {
    try {
      await p;
    } catch (e) {
      if (e instanceof CodedHttpError) return `${e.status} ${e.code}`;
      throw e;
    }
    return "no error";
  };
  /** The promise's outcome, or "blocked" when it is still waiting after `ms`. */
  const within = <T,>(p: Promise<T>, ms = 2000): Promise<T | "blocked"> =>
    Promise.race([p, new Promise<"blocked">((r) => setTimeout(() => r("blocked"), ms))]);
  const row = async (id: number) => (await db.select().from(characters).where(eq(characters.id, id)))[0];
  const lockOwn = (id: number, userId: string) =>
    db.transaction((tx) => lockOwnCharacter(tx, id, userId, { campaign: "shopNotInCampaign" }));

  /** p1's account `over` bytes past a budget of 1 MB (negative: under it), in a character in the trash. */
  const fillBudget = async (over: number): Promise<void> => {
    await setSettings({ limits: { ...DEFAULT_LIMITS, accountMb: 1 } });
    const [filler] = await db.insert(characters).values({ userId: p1, name: "Filler", data: { background: "" }, deletedAt: new Date() }).returning({ id: characters.id });
    const room = 1024 * KB - (await accountDataBytes(db, p1));
    await db.update(characters).set({ data: { background: "x".repeat(room + over) } }).where(eq(characters.id, filler.id));
  };

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
    const [{ count }] = Array.from(await db.execute(sql`SELECT count(*)::int AS count FROM characters`)) as { count: number }[];
    if (count > 0) throw new Error("TEST_DATABASE_URL must point at an empty throwaway database");
  }, 600_000);

  const truncate = () => db.execute(sql`TRUNCATE users, campaigns, characters, app_settings RESTART IDENTITY CASCADE`);

  beforeEach(async () => {
    await truncate();
    [{ id: dm }, { id: p1 }, { id: p2 }] = await db.insert(users).values([{ name: "DM" }, { name: "P1" }, { name: "P2" }]).returning({ id: users.id });
    [{ id: campaignId }, { id: otherCampaign }] = await db
      .insert(campaigns)
      .values([{ userId: dm, name: "Test" }, { userId: dm, name: "Other" }])
      .returning({ id: campaigns.id });
    [{ id: own }, { id: mate }, { id: foreign }] = await db
      .insert(characters)
      .values([
        { userId: p1, campaignId, name: "Arvid", data: { hp: 5, maxHp: 10, notes: "a" } },
        { userId: p2, campaignId, name: "Bo", data: {} },
        { userId: p2, campaignId: otherCampaign, name: "Cira", data: {} },
      ])
      .returning({ id: characters.id });
  });

  afterAll(async () => {
    await truncate();
    await release();
  });

  it("lockOwnCharacter: 404 for another user's or a trashed character, 409 with the code outside a live campaign", async () => {
    expect(await code(lockOwn(own, p1))).toBe("no error");
    expect(await code(lockOwn(own, p2))).toBe("404 notFound");
    expect(await code(lockOwn(9999, p1))).toBe("404 notFound");
    await db.update(campaigns).set({ deletedAt: new Date() }).where(eq(campaigns.id, campaignId));
    expect(await code(lockOwn(own, p1))).toBe("409 shopNotInCampaign");
    await db.update(characters).set({ campaignId: null }).where(eq(characters.id, own));
    expect(await code(lockOwn(own, p1))).toBe("409 shopNotInCampaign");
    await db.update(characters).set({ deletedAt: new Date() }).where(eq(characters.id, own));
    expect(await code(lockOwn(own, p1))).toBe("404 notFound");
  });

  it("lockOwnCharacter: a character moved out of the campaign while it waits for the lock is a 409", async () => {
    const holder = await holdInTransaction(async (tx) => {
      await tx.select({ id: characters.id }).from(characters).where(eq(characters.id, own)).for("update");
    });
    const locking = code(lockOwn(own, p1));
    await waitForRowLockWaiters(url, 1);
    await holder.tx.update(characters).set({ campaignId: null }).where(eq(characters.id, own));
    await holder.commit();
    expect(await locking).toBe("409 shopNotInCampaign");
  });

  it("lockCharacters: a character of another campaign is neither returned nor waited for", async () => {
    const holder = await holdInTransaction(async (tx) => {
      await tx.select({ id: characters.id }).from(characters).where(eq(characters.id, foreign)).for("update");
    });
    try {
      const locked = await within(db.transaction(async (tx) => [...(await lockCharacters(tx, [foreign, own], campaignId)).keys()]));
      expect(locked).toEqual([own]);
    } finally {
      await holder.commit();
    }
  });

  it("lockCharacters: takes the campaign before any character row", async () => {
    // A change of who is in the campaign (lockCampaign) holds it FOR UPDATE.
    const holder = await holdInTransaction(async (tx) => {
      await tx.execute(sql`SELECT id FROM campaigns WHERE id = ${campaignId} FOR UPDATE`);
    });
    const locking = db.transaction(async (tx) => [...(await lockCharacters(tx, [own, mate], campaignId)).keys()]);
    try {
      await waitForRowLockWaiters(url, 1);
      // While it waits for the campaign, it holds none of the characters:
      // the holder could still write them (as removePlayer does).
      const free = await db.transaction(async (tx) => tx.execute(sql`SELECT id FROM characters WHERE id IN (${own}, ${mate}) FOR UPDATE NOWAIT`));
      expect(Array.from(free)).toHaveLength(2);
    } finally {
      await holder.commit();
    }
    expect(await locking).toEqual([own, mate]);
  });

  it("mergeCharacterData: merges the top-level keys, keeps the others, and writes nothing for an empty patch", async () => {
    // Written meanwhile by another save: the merge keeps it.
    await db.update(characters).set({ data: sql`${characters.data} || '{"gold": 7}'::jsonb` }).where(eq(characters.id, own));
    const merged = await db.transaction((tx) => mergeCharacterData(tx, own, { hp: 8 }));
    expect(merged?.data).toEqual({ hp: 8, maxHp: 10, notes: "a", gold: 7 });
    const before = await row(own);
    expect(await db.transaction((tx) => mergeCharacterData(tx, own, {}))).toBeNull();
    expect((await row(own)).updatedAt).toEqual(before.updatedAt);
  });

  it("mergeCharacterData: a write that grows past the budget is a 413 and rolls back; shrinking, or without the budget, goes through", async () => {
    await fillBudget(-KB);
    const before = await row(own);
    expect(await code(db.transaction((tx) => mergeCharacterData(tx, own, { notes: "n".repeat(2 * KB) })))).toBe("413 accountOverBudget");
    expect((await row(own)).data).toEqual(before.data);

    // Past the budget (an unchecked write): shrinking still goes through.
    await db.update(characters).set({ data: { ...before.data, notes: "n".repeat(2 * KB) } }).where(eq(characters.id, own));
    expect(await code(db.transaction((tx) => mergeCharacterData(tx, own, { notes: "short" })))).toBe("no error");
    expect((await row(own)).data).toMatchObject({ notes: "short" });
    // budget: false is never refused.
    expect(await code(db.transaction((tx) => mergeCharacterData(tx, own, { notes: "m".repeat(3 * KB) }, { budget: false })))).toBe("no error");
    expect(((await row(own)).data as { notes: string }).notes).toHaveLength(3 * KB);
  });

  it("an account over its budget can still take a long rest", async () => {
    const rules: RulesDefinition = {
      ...SYSTEMS.example.rules,
      rest: {
        short: { hpDice: "1D6", hpFull: false, arcanaGain: 0, arcanaFull: false, weakenedDown: 0, weakenedClear: false, refillTransforms: false },
        long: { hpDice: "", hpFull: true, arcanaGain: 0, arcanaFull: false, weakenedDown: 0, weakenedClear: false, refillTransforms: false },
        bleedingBlocks: true,
      },
    };
    await fillBudget(KB);
    // The release's two keys come back as nulls, so the row grows.
    const res = await restCharacter(own, p1, "long", { rules, transformsFor: () => undefined }, () => 1);
    expect(res.ok).toBe(true);
    expect((await row(own)).data).toMatchObject({ hp: 10, stealing: null, longRestReleasedIn: null });
  });
});
