import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// Invitations without throwing the group out: the DM makes a new code or closes the invitations and every
// member stays, a campaign takes at most playersPerCampaign players, and a
// removal can make a new code in the same step. Clearing the code with every
// player removed (DELETE /share) stays as it was for the MCP.

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("invitations (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql, eq } = await import("drizzle-orm");
  const { users, campaigns, campaignPlayers, campaignBans, characters, appSettings } = await import("@/lib/db/schema");
  const { setSettings, DEFAULT_LIMITS } = await import("./app-settings");
  const camps = await import("./campaigns");
  let release: () => Promise<void> = async () => {};
  let dm: string;
  let player: string;
  let stranger: string;
  let campaignId: number;
  let heroId: number;
  let dmCharacterId: number;
  const OLD = "OLDC0DE2";

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
  }, 600_000);
  beforeEach(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions, app_settings RESTART IDENTITY CASCADE`);
    [{ id: dm }, { id: player }, { id: stranger }] = await db
      .insert(users)
      .values([{ name: "DM" }, { name: "P" }, { name: "S" }])
      .returning({ id: users.id });
    [{ id: campaignId }] = await db.insert(campaigns).values({ userId: dm, name: "C", shareCode: OLD }).returning({ id: campaigns.id });
    await db.insert(campaignPlayers).values({ campaignId, userId: player });
    [{ id: heroId }, { id: dmCharacterId }] = await db
      .insert(characters)
      .values([
        { userId: player, campaignId, name: "Hero", data: {} },
        { userId: dm, campaignId, name: "Guide", data: {} },
      ])
      .returning({ id: characters.id });
  });
  afterAll(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions, app_settings RESTART IDENTITY CASCADE`);
    await release();
  });

  const code = async (): Promise<string | null> => {
    const [row] = await db.select({ code: campaigns.shareCode }).from(campaigns).where(eq(campaigns.id, campaignId));
    return row.code;
  };
  const members = async (): Promise<string[]> =>
    (await db.select({ userId: campaignPlayers.userId }).from(campaignPlayers).where(eq(campaignPlayers.campaignId, campaignId))).map((r) => r.userId).sort();
  const inCampaign = async (): Promise<number[]> =>
    (await db.select({ id: characters.id }).from(characters).where(eq(characters.campaignId, campaignId))).map((r) => r.id).sort((a, b) => a - b);
  const newUsers = async (count: number): Promise<string[]> =>
    (await db.insert(users).values(Array.from({ length: count }, (_, i) => ({ name: `N${i}` }))).returning({ id: users.id })).map((u) => u.id);

  it("a new code keeps every member, and the old code stops working", async () => {
    const fresh = await camps.rotateShareCode(campaignId, dm);
    expect(fresh).toMatch(/^[A-Z2-7]{8}$/);
    expect(fresh).not.toBe(OLD);
    expect(await code()).toBe(fresh);
    expect(await members()).toEqual([player]);
    expect(await inCampaign()).toEqual([heroId, dmCharacterId].sort((a, b) => a - b));

    expect(await camps.joinCampaign(OLD, stranger)).toEqual({ code: "inviteCodeInvalid" });
    expect(await camps.joinCampaign(fresh!.toLowerCase(), stranger)).toEqual({ campaignId, campaignName: "C" });
    expect(await members()).toEqual([player, stranger].sort());
  });

  it("closing keeps every member, the old code then fails, and opening again makes a new code", async () => {
    expect(await camps.closeShareCode(campaignId, dm)).toBe(true);
    expect(await code()).toBeNull();
    expect(await members()).toEqual([player]);
    expect(await inCampaign()).toEqual([heroId, dmCharacterId].sort((a, b) => a - b));
    expect(await camps.joinCampaign(OLD, stranger)).toEqual({ code: "inviteCodeInvalid" });

    const reopened = await camps.generateShareCode(campaignId, dm);
    expect(reopened).toMatch(/^[A-Z2-7]{8}$/);
    expect(reopened).not.toBe(OLD);
    expect(await camps.joinCampaign(OLD, stranger)).toEqual({ code: "inviteCodeInvalid" });
    expect(await members()).toEqual([player]);
  });

  it("only the campaign's DM rotates or closes, and not a campaign in the trash", async () => {
    expect(await camps.rotateShareCode(campaignId, player)).toBeNull();
    expect(await camps.closeShareCode(campaignId, stranger)).toBe(false);
    expect(await code()).toBe(OLD);
    await db.update(campaigns).set({ deletedAt: new Date() }).where(eq(campaigns.id, campaignId));
    expect(await camps.rotateShareCode(campaignId, dm)).toBeNull();
    expect(await camps.closeShareCode(campaignId, dm)).toBe(false);
    expect(await code()).toBe(OLD);
  });

  it("a join racing a new code or a close either got in before it or is refused", async () => {
    for (const change of [() => camps.rotateShareCode(campaignId, dm), () => camps.closeShareCode(campaignId, dm)]) {
      for (let i = 0; i < 5; i++) {
        await db.update(campaigns).set({ shareCode: OLD }).where(eq(campaigns.id, campaignId));
        await db.delete(campaignPlayers).where(eq(campaignPlayers.userId, stranger));
        const [joined] = await Promise.all([camps.joinCampaign(OLD, stranger), change()]);
        expect(await code()).not.toBe(OLD);
        if ("code" in joined) {
          expect(joined).toEqual({ code: "inviteCodeInvalid" });
          expect(await members()).toEqual([player]);
        } else {
          expect(await members()).toEqual([player, stranger].sort());
        }
      }
    }
  });

  it("takes at most playersPerCampaign players, also when they join at the same moment", async () => {
    await setSettings({ limits: { ...DEFAULT_LIMITS, playersPerCampaign: 3 } });
    const crowd = await newUsers(6);
    const results = await Promise.all(crowd.map((u) => camps.joinCampaign(OLD, u)));
    const refused = results.filter((r) => "code" in r);
    expect(refused).toHaveLength(4);
    expect(refused).toEqual(Array(4).fill({ code: "campaignFull", params: { max: 3 } }));
    // The one already in and the two who got the places; the DM is not counted.
    expect(await members()).toHaveLength(3);
    await db.delete(appSettings);
  });

  it("lets a member at the cap bring a character, and lets one in when a place is free", async () => {
    await setSettings({ limits: { ...DEFAULT_LIMITS, playersPerCampaign: 1 } });
    await db.update(characters).set({ campaignId: null }).where(eq(characters.id, heroId));
    expect(await camps.joinCampaign(OLD, player, heroId)).toEqual({ campaignId, campaignName: "C" });
    expect(await camps.joinCampaign(OLD, stranger)).toEqual({ code: "campaignFull", params: { max: 1 } });
    expect(await camps.leaveCampaign(campaignId, player)).toBe(true);
    expect(await camps.joinCampaign(OLD, stranger)).toEqual({ campaignId, campaignName: "C" });
    expect(await members()).toEqual([stranger]);
    await db.delete(appSettings);
  });

  it("allows 12 players when nothing is set", async () => {
    expect(DEFAULT_LIMITS.playersPerCampaign).toBe(12);
    for (const u of await newUsers(11)) expect(await camps.joinCampaign(OLD, u)).toEqual({ campaignId, campaignName: "C" });
    expect(await camps.joinCampaign(OLD, stranger)).toEqual({ code: "campaignFull", params: { max: 12 } });
    expect(await members()).toHaveLength(12);
  });

  it("removing a player can make a new code in the same step, and closed invitations stay closed", async () => {
    const [other] = await newUsers(1);
    await db.insert(campaignPlayers).values({ campaignId, userId: other });

    expect(await camps.removePlayer(campaignId, player, dm)).toBe(true);
    expect(await code()).toBe(OLD);

    expect(await camps.removePlayer(campaignId, other, dm, { newCode: true })).toBe(true);
    const fresh = await code();
    expect(fresh).toMatch(/^[A-Z2-7]{8}$/);
    expect(fresh).not.toBe(OLD);
    const bans = await db.select({ userId: campaignBans.userId }).from(campaignBans).where(eq(campaignBans.campaignId, campaignId));
    expect(bans.map((b) => b.userId).sort()).toEqual([player, other].sort());

    // Not a member: nothing removed, and the code stays.
    expect(await camps.removePlayer(campaignId, stranger, dm, { newCode: true })).toBe(false);
    expect(await code()).toBe(fresh);

    await camps.closeShareCode(campaignId, dm);
    await db.insert(campaignPlayers).values({ campaignId, userId: stranger });
    expect(await camps.removePlayer(campaignId, stranger, dm, { newCode: true })).toBe(true);
    expect(await code()).toBeNull();
  });

  it("clearing the code with DELETE still removes every player and detaches their characters", async () => {
    const [other] = await newUsers(1);
    await db.insert(campaignPlayers).values({ campaignId, userId: other });
    expect(await camps.revokeShareCode(campaignId, dm)).toBe(true);
    expect(await code()).toBeNull();
    expect(await members()).toEqual([]);
    // The DM's own character stays; the player's leaves with them.
    expect(await inCampaign()).toEqual([dmCharacterId]);
    expect(await camps.revokeShareCode(campaignId, player)).toBe(false);
  });
});
