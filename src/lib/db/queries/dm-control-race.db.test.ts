import { beforeAll, beforeEach, afterAll, describe, expect, it } from "vitest";

// The DM's control actions check that the character is in the DM's campaign
// in the same statement that takes the row lock. A player who leaves the
// campaign while the DM's action waits for the lock takes the character out
// of the DM's reach: nothing is written, as for the Void corruption.

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("the DM's control actions and a player who leaves at the same time (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql, eq } = await import("drizzle-orm");
  const { users, campaigns, characters, campaignItems } = await import("@/lib/db/schema");
  const chars = await import("./characters");

  let dm: string;
  let player: string;
  let campaignId: number;
  let arvid: number;
  let stashId: number;
  let mapId: number;
  let release: () => Promise<void> = async () => {};

  const truncate = () => db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions RESTART IDENTITY CASCADE`);

  /** The row as the actions could change it. */
  const stored = async () => {
    const [row] = await db
      .select({
        data: characters.data,
        xp: characters.xp,
        xpSpent: characters.xpSpent,
        attributesLocked: characters.attributesLocked,
        locksDmHeld: characters.locksDmHeld,
      })
      .from(characters)
      .where(eq(characters.id, arvid));
    return row;
  };

  /**
   * Runs `action` while another transaction holds the character's row: once
   * the action waits for the row lock, the player leaves the campaign in that
   * transaction and it commits.
   */
  const whileLeaving = async (action: () => Promise<unknown>): Promise<unknown> => {
    let started: Promise<unknown> = Promise.resolve();
    await db.transaction(async (tx) => {
      await tx.select({ id: characters.id }).from(characters).where(eq(characters.id, arvid)).for("update");
      started = action();
      for (let i = 0; i < 100; i++) {
        const [{ n }] = Array.from(
          await db.execute(
            sql`SELECT count(*)::int AS n FROM pg_stat_activity WHERE pid <> pg_backend_pid() AND wait_event_type = 'Lock' AND wait_event IN ('transactionid', 'tuple')`,
          ),
        ) as { n: number }[];
        if (n > 0) break;
        await new Promise((r) => setTimeout(r, 20));
      }
      await tx.update(characters).set({ campaignId: null, locksDmHeld: false }).where(eq(characters.id, arvid));
    });
    return started;
  };

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
    const [{ n }] = Array.from(await db.execute(sql`SELECT count(*)::int AS n FROM characters`)) as { n: number }[];
    if (n > 0) throw new Error("TEST_DATABASE_URL must point at an empty throwaway database");
  }, 600_000);

  beforeEach(async () => {
    await truncate();
    [{ id: dm }, { id: player }] = await db.insert(users).values([{ name: "DM" }, { name: "P" }]).returning({ id: users.id });
    [{ id: campaignId }] = await db.insert(campaigns).values({ userId: dm, name: "C" }).returning({ id: campaigns.id });
    [{ id: stashId }, { id: mapId }] = await db
      .insert(campaignItems)
      .values([
        { campaignId, kind: "quest", data: { name: "Nyckel", description: "" } },
        { campaignId, kind: "quest", data: { name: "Karta", description: "" } },
      ])
      .returning({ id: campaignItems.id });
    [{ id: arvid }] = await db
      .insert(characters)
      .values({
        userId: player,
        campaignId,
        name: "Arvid",
        xp: 10,
        xpSpent: 2,
        data: {
          hp: 5,
          maxHp: 10,
          attributes: { Strength: 1 },
          dmEquipment: [{ name: "Hjälm", type: "armor", hp: 2, maxHp: 3 }],
          questItems: [{ name: "Nyckel", description: "", stashId }],
        },
      })
      .returning({ id: characters.id });
  });

  afterAll(async () => {
    await truncate();
    await release();
  });

  const actions: [string, () => Promise<unknown>, (out: unknown) => boolean][] = [
    ["giving XP", () => chars.dmGiveXp(arvid, dm, campaignId, 5), (out) => out === null],
    ["resetting XP", () => chars.dmResetXp(arvid, dm, campaignId), (out) => out === null],
    ["setting the locks", () => chars.dmSetLocks(arvid, dm, campaignId, { attributesLocked: true }), (out) => out === null],
    ["changing HP", () => chars.dmUpdateHp(arvid, dm, campaignId, { delta: -1 }), (out) => out === null],
    ["adjusting stats", () => chars.dmAdjustStats(arvid, dm, campaignId, { attributes: { Strength: 1 } }), (out) => out === null],
    ["changing equipment HP", () => chars.dmUpdateEquipmentHp(arvid, dm, campaignId, { index: 0, name: "Hjälm" }, 1), (out) => out === null],
    ["giving an item", () => chars.dmGiveItem(arvid, dm, campaignId, { name: "Karta", description: "", stashId: mapId }), (out) => out === null],
    [
      "taking an item back",
      () => chars.dmRemoveItem(arvid, dm, campaignId, { name: "Nyckel", stashId }),
      (out) => JSON.stringify(out) === JSON.stringify({ taken: false, reason: "notFound" }),
    ],
  ];

  for (const [what, action, refused] of actions) {
    it(`${what} writes nothing to a character whose player left the campaign while it waited`, async () => {
      const before = await stored();
      const out = await whileLeaving(action);
      expect(refused(out)).toBe(true);
      expect(await stored()).toEqual(before);
    });
  }

  it("each action still works on a character in the campaign", async () => {
    expect(await chars.dmGiveXp(arvid, dm, campaignId, 5)).toMatchObject({ xp: 15 });
    expect(await chars.dmSetLocks(arvid, dm, campaignId, { attributesLocked: true })).toMatchObject({ attributesLocked: true, locksDmHeld: true });
    expect(await chars.dmUpdateHp(arvid, dm, campaignId, { delta: -1 })).not.toBeNull();
    expect(await chars.dmAdjustStats(arvid, dm, campaignId, { attributes: { Strength: 1 } })).not.toBeNull();
    expect(await chars.dmUpdateEquipmentHp(arvid, dm, campaignId, { index: 0, name: "Hjälm" }, 1)).not.toBeNull();
    expect(await chars.dmRemoveItem(arvid, dm, campaignId, { name: "Nyckel", stashId })).toEqual({ taken: true });
    expect(await chars.dmGiveItem(arvid, dm, campaignId, { name: "Karta", description: "", stashId: mapId })).not.toBeNull();
    expect(await chars.dmResetXp(arvid, dm, campaignId)).toMatchObject({ xp: 0, xpSpent: 0 });
    const after = await stored();
    expect(after.data).toMatchObject({ hp: 4, attributes: { Strength: 2 }, dmEquipment: [{ hp: 1 }], questItems: [{ stashId: mapId }] });
  });

  it("each action is refused for another user and through another campaign", async () => {
    const [{ id: other }] = await db.insert(campaigns).values({ userId: dm, name: "D" }).returning({ id: campaigns.id });
    const before = await stored();
    expect(await chars.dmGiveXp(arvid, player, campaignId, 5)).toBeNull();
    expect(await chars.dmGiveXp(arvid, dm, other, 5)).toBeNull();
    expect(await chars.dmResetXp(arvid, player, campaignId)).toBeNull();
    expect(await chars.dmSetLocks(arvid, dm, other, { attributesLocked: true })).toBeNull();
    expect(await chars.dmUpdateHp(arvid, player, campaignId, { hp: 1 })).toBeNull();
    expect(await chars.dmAdjustStats(arvid, dm, other, { attributes: { Strength: 1 } })).toBeNull();
    expect(await chars.dmUpdateEquipmentHp(arvid, player, campaignId, { index: 0 }, 1)).toBeNull();
    expect(await chars.dmGiveItem(arvid, dm, other, { name: "Karta", description: "", stashId: mapId })).toBeNull();
    expect(await chars.dmRemoveItem(arvid, player, campaignId, { name: "Nyckel", stashId })).toEqual({ taken: false, reason: "notFound" });
    expect(await stored()).toEqual(before);
  });
});
