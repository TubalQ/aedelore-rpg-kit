import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CampaignVersions } from "@/lib/realtime/tables";

// What the live stream reads: who may follow a campaign, and a
// version per table that moves with every change to the campaign's rows in
// it and with nothing else. Last, the real triggers and hub: a change reaches
// the campaign's streams once, with its version, and a removed player's
// stream is told it is gone. Skipped unless TEST_DATABASE_URL is set.

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("the live stream's reads (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql, eq } = await import("drizzle-orm");
  const { users, campaigns, campaignPlayers, campaignBans, campaignItems, campaignTransfers, characters, gameSessions } = await import("@/lib/db/schema");
  const { canFollowCampaign, readCampaignChange, readCampaignLiveState } = await import("./campaign-live");

  let release: () => Promise<void> = async () => {};
  let dm: string;
  let p1: string;
  let p2: string;
  let stranger: string;
  let a: number;
  let b: number;
  let aria: number;

  const versions = async (campaignId: number): Promise<CampaignVersions> => (await readCampaignLiveState(campaignId, dm)).versions;

  /** The tables whose version moved for the campaign while `run` ran. */
  async function moved(campaignId: number, run: () => Promise<unknown>): Promise<string[]> {
    const before = await versions(campaignId);
    await run();
    const after = await versions(campaignId);
    return Object.keys(before).filter((t) => before[t as keyof CampaignVersions] !== after[t as keyof CampaignVersions]);
  }

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions RESTART IDENTITY CASCADE`);
    [{ id: dm }, { id: p1 }, { id: p2 }, { id: stranger }] = await db
      .insert(users)
      .values([{ name: "DM" }, { name: "P1" }, { name: "P2" }, { name: "S" }])
      .returning({ id: users.id });
    [{ id: a }, { id: b }] = await db.insert(campaigns).values([{ userId: dm, name: "A" }, { userId: stranger, name: "B" }]).returning({ id: campaigns.id });
    await db.insert(campaignPlayers).values([p1, p2].map((userId) => ({ campaignId: a, userId })));
    [{ id: aria }] = await db.insert(characters).values({ userId: p1, campaignId: a, name: "Aria", data: {} }).returning({ id: characters.id });
    await db.insert(gameSessions).values({ campaignId: a, userId: dm, sessionNumber: 1, data: {} });
  }, 600_000);

  afterAll(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions RESTART IDENTITY CASCADE`);
    await release();
  });

  it("lets the DM and the players follow, and nobody else", async () => {
    expect(await canFollowCampaign(a, dm)).toBe(true);
    expect(await canFollowCampaign(a, p1)).toBe(true);
    expect(await canFollowCampaign(a, stranger)).toBe(false);
    expect(await canFollowCampaign(b, p1)).toBe(false);
    expect((await readCampaignLiveState(a, p2)).follows).toBe(true);
    expect((await readCampaignLiveState(a, stranger)).follows).toBe(false);
    const { followers } = await readCampaignChange(a, "campaign_players", [dm, p1, p2, stranger, p1]);
    expect([...followers!].sort()).toEqual([dm, p1, p2].sort());
    expect((await readCampaignChange(a, "campaign_players", [])).followers).toEqual(new Set());
    expect((await readCampaignChange(a, "characters", null)).followers).toBeNull();
  });

  it("gives every table a version that stays put while nothing changes", async () => {
    const first = await versions(a);
    expect(Object.keys(first).sort()).toEqual(["campaign_bans", "campaign_items", "campaign_players", "campaign_shop_haggles", "campaign_shop_stock", "campaign_transfers", "campaigns", "characters", "game_sessions"]);
    for (const v of Object.values(first)) expect(v).toMatch(/^[0-9a-f]{16}$/);
    expect(await versions(a)).toEqual(first);
    expect((await readCampaignChange(a, "characters", null)).version).toBe(first.characters);
    // Another campaign's versions are its own.
    expect((await versions(b)).characters).not.toBe(first.characters);
  });

  it("moves only the changed table's version, and only for that campaign", async () => {
    const bBefore = await versions(b);
    expect(await moved(a, () => db.update(characters).set({ xp: 5 }).where(eq(characters.id, aria)))).toEqual(["characters"]);
    expect(await moved(a, () => db.insert(gameSessions).values({ campaignId: a, userId: dm, sessionNumber: 2, data: {} }))).toEqual(["game_sessions"]);
    expect(await moved(a, () => db.update(gameSessions).set({ deletedAt: new Date() }).where(eq(gameSessions.sessionNumber, 2)))).toEqual(["game_sessions"]);
    expect(await moved(a, () => db.delete(gameSessions).where(eq(gameSessions.sessionNumber, 2)))).toEqual(["game_sessions"]);
    expect(await moved(a, () => db.insert(campaignItems).values({ campaignId: a, kind: "quest", data: { name: "Map" } }))).toEqual(["campaign_items"]);
    expect(await moved(a, () => db.insert(campaignBans).values({ campaignId: a, userId: stranger }))).toEqual(["campaign_bans"]);
    expect(await moved(a, () => db.update(campaigns).set({ name: "A2" }).where(eq(campaigns.id, a)))).toEqual(["campaigns"]);
    expect(await moved(a, () => db.insert(campaignTransfers).values({ campaignId: a, userId: p1 }))).toEqual(["campaign_transfers"]);
    expect(await moved(a, () => db.delete(campaignTransfers).where(eq(campaignTransfers.campaignId, a)))).toEqual(["campaign_transfers"]);
    expect(await versions(b)).toEqual(bBefore);
  });

  it("moves with a character that leaves and a player that goes, and not with a lock", async () => {
    expect(await moved(a, () => db.execute(sql`UPDATE characters SET campaign_id = NULL WHERE id = ${aria}`))).toEqual(["characters"]);
    expect(await moved(a, () => db.execute(sql`UPDATE characters SET campaign_id = ${a} WHERE id = ${aria}`))).toEqual(["characters"]);
    expect(await moved(a, () => db.delete(campaignPlayers).where(eq(campaignPlayers.userId, p2)))).toEqual(["campaign_players"]);
    expect(await moved(a, () => db.insert(campaignPlayers).values({ campaignId: a, userId: p2 }))).toEqual(["campaign_players"]);
    // lockCampaign takes the row for a change to membership: that alone is no change.
    expect(await moved(a, () => db.transaction((tx) => tx.execute(sql`SELECT id FROM campaigns WHERE id = ${a} FOR UPDATE`)))).toEqual([]);
  });

  it("hands a change to the campaign's streams once, with its version, and tells a removed player it is gone", async () => {
    const { subscribeCampaign } = await import("@/lib/realtime/changes");
    type Got = { events: { t: string; v: string | null }[]; gone: boolean; failed: boolean };
    const follow = async (campaignId: number, userId: string): Promise<{ got: Got; stop: () => void }> => {
      const got: Got = { events: [], gone: false, failed: false };
      const stop = await subscribeCampaign(campaignId, {
        userId,
        change: (e) => got.events.push(e),
        gone: () => (got.gone = true),
        failed: () => (got.failed = true),
      });
      return { got, stop };
    };
    const until = async (check: () => boolean): Promise<void> => {
      const end = Date.now() + 5000;
      while (!check()) {
        if (Date.now() > end) throw new Error("timed out");
        await new Promise((r) => setTimeout(r, 20));
      }
    };
    const streams = [await follow(a, dm), await follow(a, p1), await follow(a, p2), await follow(b, stranger)];
    const [ofDm, ofP1, ofP2, ofB] = streams.map((s) => s.got);

    await db.update(characters).set({ xp: 9 }).where(eq(characters.id, aria));
    await until(() => [ofDm, ofP1, ofP2].every((g) => g.events.some((e) => e.t === "characters")));
    const version = (await versions(a)).characters;
    for (const g of [ofDm, ofP1, ofP2]) expect(g.events.filter((e) => e.t === "characters")).toEqual([{ t: "characters", v: version }]);
    expect(ofB.events).toEqual([]);

    await db.delete(campaignPlayers).where(eq(campaignPlayers.userId, p2));
    await until(() => ofP2.gone && ofP1.events.some((e) => e.t === "campaign_players"));
    expect(ofDm.events.map((e) => e.t)).toContain("campaign_players");
    expect(ofP2.events.map((e) => e.t)).not.toContain("campaign_players");
    expect([ofDm.gone, ofP1.gone, ofB.gone, ofDm.failed, ofP1.failed]).toEqual([false, false, false, false, false]);
    for (const s of streams) s.stop();
  });
});
