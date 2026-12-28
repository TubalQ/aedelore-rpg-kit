import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// Enemy templates in the campaign stash: an encounter gets copies of a
// template, and a copy is its own enemy from then on. Damage to a copy never
// reaches the template, the copies are listed where the template is used but
// do not keep it from being deleted, and a template is never placed in a
// session.
//
// Same setup as the other *.db.test.ts: an empty throwaway database with the
// app's schema, skipped unless TEST_DATABASE_URL is set.

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("enemy templates in the campaign stash (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { eq, sql } = await import("drizzle-orm");
  const { users, campaigns, campaignItems, gameSessions } = await import("@/lib/db/schema");
  const { SessionDataSchema } = await import("@/lib/schemas/session");
  const { StashEnemyInputSchema } = await import("@/lib/schemas/stash");
  const { sanitizeDataPatch } = await import("@/lib/schemas/tolerant");
  const { enemyFromTemplate } = await import("@/lib/session/enemy-template");
  const sessions = await import("./sessions");
  const stash = await import("./stash");

  type Rec = Record<string, unknown>;
  let release: () => Promise<void> = async () => {};
  let dm: string;
  let campaignId: number;
  let s1: number;

  async function save(sessionId: number, data: Rec, base?: Rec) {
    const clean = (v: Rec | undefined): Rec | undefined => {
      if (!v) return undefined;
      const result = sanitizeDataPatch(SessionDataSchema, v);
      if (!result.ok) throw new Error(`bad keys ${result.unknownKeys}`);
      return result.patch;
    };
    const out = await sessions.updateSession(sessionId, dm, { data: clean(data), base: clean(base) });
    if (!out) throw new Error("not saved");
    return out;
  }

  const entryData = async (id: number): Promise<Rec> =>
    (await db.select({ data: campaignItems.data }).from(campaignItems).where(eq(campaignItems.id, id)))[0].data;
  const storedEnemies = async (sessionId: number): Promise<Rec[]> => {
    const [row] = await db.select({ data: gameSessions.data }).from(gameSessions).where(eq(gameSessions.id, sessionId));
    const encounters = (row.data.encounters ?? []) as { enemies: Rec[] }[];
    return encounters.flatMap((e) => e.enemies);
  };

  const guard = StashEnemyInputSchema.parse({ name: "Gate Guard", maxHp: 12, atkBonus: "+3", dmg: "1d10", weapon: "Halberd" });

  async function template(): Promise<{ id: number; updatedAt: string }> {
    const row = await stash.createStashEntry(campaignId, "enemy", guard);
    return { id: row.id, updatedAt: row.updatedAt.toISOString() };
  }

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
    [{ id: s1 }] = await db.insert(gameSessions).values({ campaignId, userId: dm, sessionNumber: 1, data: {} }).returning({ id: gameSessions.id });
  });

  afterAll(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions RESTART IDENTITY CASCADE`);
    await release();
  });

  it("damage to a copy is saved on the copy and never reaches the template", async () => {
    const t = await template();
    const enemies = enemyFromTemplate(guard, { count: 3, existing: [], source: { templateId: t.id, templateAt: t.updatedAt } });
    await save(s1, { encounters: [{ name: "Bridge", enemies }] });
    const hurt = enemies.map((e, i) => (i === 1 ? { ...e, hp: 4 } : e));
    await save(s1, { encounters: [{ name: "Bridge", enemies: hurt }] }, { encounters: [{ name: "Bridge", enemies }] });

    const stored = await storedEnemies(s1);
    expect(stored.map((e) => [e.name, e.hp])).toEqual([["Gate Guard 1", 12], ["Gate Guard 2", 4], ["Gate Guard 3", 12]]);
    expect(stored[1]).toMatchObject({ templateId: t.id, templateAt: t.updatedAt, maxHp: 12 });
    expect(await entryData(t.id)).toEqual(guard);
  });

  it("an edit of the template leaves the copies as they are", async () => {
    const t = await template();
    const enemies = enemyFromTemplate(guard, { count: 2, existing: [], source: { templateId: t.id, templateAt: t.updatedAt } });
    await save(s1, { encounters: [{ name: "Bridge", enemies }] });
    await stash.updateStashEntry(campaignId, t.id, { ...guard, maxHp: 30 });
    const stored = await storedEnemies(s1);
    expect(stored.map((e) => e.maxHp)).toEqual([12, 12]);
    const [entry] = await stash.listStash(campaignId);
    expect(Date.parse(entry.updatedAt)).toBeGreaterThan(Date.parse(t.updatedAt));
  });

  it("lists the encounters with copies, which do not keep the template from being deleted", async () => {
    const t = await template();
    const copies = enemyFromTemplate(guard, { count: 2, existing: [], source: { templateId: t.id, templateAt: t.updatedAt } });
    await save(s1, { encounters: [{ name: "Bridge", day: "2", enemies: [...copies, { name: "Bandit", maxHp: 5, hp: 5 }] }, { name: "Gate", enemies: [] }] });

    const [entry] = await stash.listStash(campaignId);
    expect(entry.kind).toBe("enemy");
    expect(entry.placements).toEqual([]);
    expect(entry.uses).toEqual([{ sessionId: s1, sessionNumber: 1, sessionTitle: "", scene: "Bridge", day: "2", time: null, count: 2 }]);

    expect(await stash.deleteStashEntry(campaignId, t.id)).toBe("deleted");
    const stored = await storedEnemies(s1);
    expect(stored.map((e) => e.name)).toEqual(["Gate Guard 1", "Gate Guard 2", "Bandit"]);
    expect(stored[0].templateId).toBe(t.id);
  });

  it("never places a template in a session", async () => {
    const t = await template();
    const result = await stash.placeStashEntry(campaignId, t.id, { sessionId: s1, plannedLocation: "", day: null, time: null, notes: "" });
    expect(result).toBe("not_placeable");
    expect(await storedEnemies(s1)).toEqual([]);
  });

  it("keeps an enemy's bestiary creature through a save", async () => {
    await save(s1, { encounters: [{ name: "Wood", enemies: [{ name: "Ash Hound", maxHp: 34, hp: 34, creature: "ash-hound", creatureRev: "rev1", templateAt: null }] }] });
    expect((await storedEnemies(s1))[0]).toMatchObject({ creature: "ash-hound", creatureRev: "rev1", templateAt: null });
  });
});
