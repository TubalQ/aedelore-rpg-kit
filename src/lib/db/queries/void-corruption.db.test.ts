import { beforeAll, beforeEach, afterAll, describe, expect, it } from "vitest";
import type { VoidStageData } from "@/systems/types";

// Void corruption: only the campaign's DM changes the step, through the DM
// endpoint (dmSetVoidCorruption), on the stored value and within the stages,
// and from the stage where the DM takes over it cannot be lowered by steps,
// only released to 0 (dmReleaseVoidCorruption). No save of
// the sheet writes it, the player's or the DM's, and a new character starts at
// step 0. Only the owner and the campaign's DM read it.
//
// Same setup as dm-equipment-hp.db.test.ts: an empty throwaway database with
// the app's schema, skipped unless TEST_DATABASE_URL is set.

const url = process.env.TEST_DATABASE_URL;
const stage = (name: string, gmTakesOver = false): VoidStageData => ({ name, description: "", boon: "", abilityName: "", ability: "", price: "", gmTakesOver });
// Four stages without a takeover for the range, and the seed's, where the DM
// takes over at the last one.
const FOUR = ["One", "Two", "Three", "Four"].map((n) => stage(n));
const MAX = FOUR.length;
const TURNING = [stage("Whisper"), stage("Hunger"), stage("Seeing"), stage("Turning", true)];

describe.skipIf(!url)("Void corruption on the character (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql, eq } = await import("drizzle-orm");
  const { users, campaigns, campaignPlayers, characters } = await import("@/lib/db/schema");
  const chars = await import("./characters");
  const camps = await import("./campaigns");

  let dm: string;
  let player: string;
  let campaignId: number;
  let otherCampaign: number;
  let arvid: number;
  let release: () => Promise<void> = async () => {};

  const step = async (id: number): Promise<unknown> => {
    const [row] = await db.select({ data: characters.data }).from(characters).where(eq(characters.id, id));
    return (row.data as { voidCorruption?: unknown }).voidCorruption;
  };

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
    const [{ n }] = Array.from(await db.execute(sql`SELECT count(*)::int AS n FROM characters`)) as { n: number }[];
    if (n > 0) throw new Error("TEST_DATABASE_URL must point at an empty throwaway database");
  }, 600_000);

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions RESTART IDENTITY CASCADE`);
    [{ id: dm }, { id: player }] = await db.insert(users).values([{ name: "DM" }, { name: "P" }]).returning({ id: users.id });
    [{ id: campaignId }, { id: otherCampaign }] = await db
      .insert(campaigns)
      .values([{ userId: dm, name: "C" }, { userId: player, name: "Other" }])
      .returning({ id: campaigns.id });
    [{ id: arvid }] = await db
      .insert(characters)
      .values({ userId: player, campaignId, name: "Arvid", data: { hp: 10, maxHp: 10 } })
      .returning({ id: characters.id });
  });

  afterAll(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions RESTART IDENTITY CASCADE`);
    await release();
  });

  it("the DM sets a step and moves it by deltas on the stored value: two quick clicks count twice", async () => {
    expect(await chars.dmSetVoidCorruption(arvid, dm, campaignId, { level: 1 }, FOUR)).toMatchObject({ ok: true });
    await Promise.all([
      chars.dmSetVoidCorruption(arvid, dm, campaignId, { delta: 1 }, FOUR),
      chars.dmSetVoidCorruption(arvid, dm, campaignId, { delta: 1 }, FOUR),
    ]);
    expect(await step(arvid)).toBe(3);
    await chars.dmSetVoidCorruption(arvid, dm, campaignId, { delta: -1 }, FOUR);
    expect(await step(arvid)).toBe(2);
  });

  it("stays between 0 and the number of stages, also from a stored value above them", async () => {
    await chars.dmSetVoidCorruption(arvid, dm, campaignId, { delta: 9 }, FOUR);
    expect(await step(arvid)).toBe(MAX);
    await chars.dmSetVoidCorruption(arvid, dm, campaignId, { delta: -9 }, FOUR);
    expect(await step(arvid)).toBe(0);
    // A stage removed in /system-admin since: the stored 4 counts as the last of 3.
    await db.update(characters).set({ data: sql`${characters.data} || '{"voidCorruption": 4}'::jsonb` }).where(eq(characters.id, arvid));
    await chars.dmSetVoidCorruption(arvid, dm, campaignId, { delta: -1 }, FOUR.slice(0, 3));
    expect(await step(arvid)).toBe(2);
  });

  it("is refused for anyone but the campaign's DM, and through another campaign", async () => {
    const notFound = { ok: false, reason: "not_found" };
    expect(await chars.dmSetVoidCorruption(arvid, player, campaignId, { level: 2 }, FOUR)).toEqual(notFound);
    expect(await chars.dmSetVoidCorruption(arvid, player, otherCampaign, { level: 2 }, FOUR)).toEqual(notFound);
    expect(await chars.dmSetVoidCorruption(arvid, dm, otherCampaign, { level: 2 }, FOUR)).toEqual(notFound);
    expect(await step(arvid)).toBeUndefined();
  });

  it("is refused for a character that left the campaign while the DM waited for the row lock", async () => {
    // Another transaction holds the row; the DM's change waits for it. The
    // player leaves the campaign in that transaction, and once the lock is free
    // the character is no longer the DM's to change.
    let started: Promise<unknown> = Promise.resolve();
    await db.transaction(async (tx) => {
      await tx.select({ id: characters.id }).from(characters).where(eq(characters.id, arvid)).for("update");
      started = chars.dmSetVoidCorruption(arvid, dm, campaignId, { level: 2 }, FOUR);
      for (let i = 0; i < 100; i++) {
        const [{ n }] = Array.from(
          await db.execute(sql`SELECT count(*)::int AS n FROM pg_stat_activity WHERE pid <> pg_backend_pid() AND wait_event_type = 'Lock' AND query ILIKE '%for update%'`),
        ) as { n: number }[];
        if (n > 0) break;
        await new Promise((r) => setTimeout(r, 20));
      }
      await tx.update(characters).set({ campaignId: null }).where(eq(characters.id, arvid));
    });
    expect(await started).toEqual({ ok: false, reason: "not_found" });
    expect(await step(arvid)).toBeUndefined();
  });

  it("is refused for a trashed character and in a trashed campaign", async () => {
    const notFound = { ok: false, reason: "not_found" };
    await db.update(characters).set({ deletedAt: new Date() }).where(eq(characters.id, arvid));
    expect(await chars.dmSetVoidCorruption(arvid, dm, campaignId, { level: 1 }, FOUR)).toEqual(notFound);
    await db.update(characters).set({ deletedAt: null }).where(eq(characters.id, arvid));
    await db.update(campaigns).set({ deletedAt: new Date() }).where(eq(campaigns.id, campaignId));
    expect(await chars.dmSetVoidCorruption(arvid, dm, campaignId, { level: 1 }, FOUR)).toEqual(notFound);
    expect(await step(arvid)).toBeUndefined();
  });

  it("lowers freely before the stage where the DM takes over, and from it not at all", async () => {
    await chars.dmSetVoidCorruption(arvid, dm, campaignId, { level: 3 }, TURNING);
    expect(await chars.dmSetVoidCorruption(arvid, dm, campaignId, { delta: -1 }, TURNING)).toMatchObject({ ok: true });
    expect(await step(arvid)).toBe(2);
    await chars.dmSetVoidCorruption(arvid, dm, campaignId, { level: 4 }, TURNING);
    const final = { ok: false, reason: "final_stage" };
    expect(await chars.dmSetVoidCorruption(arvid, dm, campaignId, { delta: -1 }, TURNING)).toEqual(final);
    expect(await chars.dmSetVoidCorruption(arvid, dm, campaignId, { level: 0 }, TURNING)).toEqual(final);
    expect(await step(arvid)).toBe(4);
    // The same step again is no change, and goes through.
    expect(await chars.dmSetVoidCorruption(arvid, dm, campaignId, { level: 4 }, TURNING)).toMatchObject({ ok: true });
  });

  // Releasing the corruption is the DM's way back, from any stage.
  it("the DM releases the character to 0 from the stage where the DM takes over, and lowering by steps stays refused", async () => {
    await chars.dmSetVoidCorruption(arvid, dm, campaignId, { level: 4 }, TURNING);
    expect(await chars.dmSetVoidCorruption(arvid, dm, campaignId, { delta: -1 }, TURNING)).toEqual({ ok: false, reason: "final_stage" });
    const released = await chars.dmReleaseVoidCorruption(arvid, dm, campaignId);
    expect(released).toMatchObject({ ok: true });
    if (released.ok) expect(released.character.data.voidCorruption).toBe(0);
    expect(await step(arvid)).toBe(0);
    // From 0 the meter works as before, and a release at 0 is no change.
    expect(await chars.dmSetVoidCorruption(arvid, dm, campaignId, { delta: 1 }, TURNING)).toMatchObject({ ok: true });
    expect(await step(arvid)).toBe(1);
    await chars.dmReleaseVoidCorruption(arvid, dm, campaignId);
    expect(await chars.dmReleaseVoidCorruption(arvid, dm, campaignId)).toMatchObject({ ok: true });
    expect(await step(arvid)).toBe(0);
  });

  it("a release keeps the rest of the character's data", async () => {
    await chars.dmSetVoidCorruption(arvid, dm, campaignId, { level: 2 }, FOUR);
    await chars.dmReleaseVoidCorruption(arvid, dm, campaignId);
    const [row] = await db.select({ data: characters.data }).from(characters).where(eq(characters.id, arvid));
    expect(row.data).toMatchObject({ hp: 10, maxHp: 10, voidCorruption: 0 });
  });

  it("a release is refused for anyone but the campaign's DM, through another campaign, and for a trashed character", async () => {
    await chars.dmSetVoidCorruption(arvid, dm, campaignId, { level: 2 }, FOUR);
    const notFound = { ok: false, reason: "not_found" };
    expect(await chars.dmReleaseVoidCorruption(arvid, player, campaignId)).toEqual(notFound);
    expect(await chars.dmReleaseVoidCorruption(arvid, player, otherCampaign)).toEqual(notFound);
    expect(await chars.dmReleaseVoidCorruption(arvid, dm, otherCampaign)).toEqual(notFound);
    await db.update(characters).set({ deletedAt: new Date() }).where(eq(characters.id, arvid));
    expect(await chars.dmReleaseVoidCorruption(arvid, dm, campaignId)).toEqual(notFound);
    expect(await step(arvid)).toBe(2);
  });

  it("a release waits for the row lock and is refused when the character left the campaign meanwhile", async () => {
    await chars.dmSetVoidCorruption(arvid, dm, campaignId, { level: 2 }, FOUR);
    let started: Promise<unknown> = Promise.resolve();
    await db.transaction(async (tx) => {
      await tx.select({ id: characters.id }).from(characters).where(eq(characters.id, arvid)).for("update");
      started = chars.dmReleaseVoidCorruption(arvid, dm, campaignId);
      for (let i = 0; i < 100; i++) {
        const [{ n }] = Array.from(
          await db.execute(sql`SELECT count(*)::int AS n FROM pg_stat_activity WHERE pid <> pg_backend_pid() AND wait_event_type = 'Lock' AND query ILIKE '%for update%'`),
        ) as { n: number }[];
        if (n > 0) break;
        await new Promise((r) => setTimeout(r, 20));
      }
      await tx.update(characters).set({ campaignId: null }).where(eq(characters.id, arvid));
    });
    expect(await started).toEqual({ ok: false, reason: "not_found" });
    expect(await step(arvid)).toBe(2);
  });

  it("no save of the sheet writes it, the player's or the DM's, and the rest of the save goes through", async () => {
    await chars.dmSetVoidCorruption(arvid, dm, campaignId, { level: 2 }, FOUR);
    const byPlayer = await chars.updateCharacter(arvid, player, { data: { voidCorruption: 0, hp: 7 } });
    expect(byPlayer.ok).toBe(true);
    const byDm = await chars.updateCharacter(arvid, dm, { data: { voidCorruption: 4 }, base: { voidCorruption: 2 } });
    expect(byDm.ok).toBe(true);
    expect(await step(arvid)).toBe(2);
    if (byDm.ok) expect(byDm.character.data.voidCorruption).toBe(2);
    const [row] = await db.select({ data: characters.data }).from(characters).where(eq(characters.id, arvid));
    expect((row.data as { hp: number }).hp).toBe(7);
  });

  it("only the owner and the campaign's DM read the step: no view another player gets carries it", async () => {
    const [{ id: other }] = await db.insert(users).values({ name: "O" }).returning({ id: users.id });
    await db.insert(campaignPlayers).values([{ campaignId, userId: player }, { campaignId, userId: other }]);
    await db.insert(characters).values({ userId: other, campaignId, name: "Bo", data: {} });
    await chars.dmSetVoidCorruption(arvid, dm, campaignId, { level: 2 }, FOUR);

    expect((await chars.getCharacterForViewer(arvid, player))?.data.voidCorruption).toBe(2);
    expect((await chars.getCharacterForViewer(arvid, dm))?.data.voidCorruption).toBe(2);
    expect(await chars.getCharacterForViewer(arvid, other)).toBeNull();
    // The DM's list of the campaign's characters (also behind the table view and get_table).
    expect(await camps.getCampaignCharacters(campaignId, other)).toBeNull();
    // The party in the player view, and the players list, give name, race and class only.
    const view = await camps.getPlayerCampaignView(campaignId, other);
    expect(view?.party.map((p) => Object.keys(p).sort())).toEqual([["class", "name", "race"], ["class", "name", "race"]]);
    expect(JSON.stringify(view)).not.toContain("voidCorruption");
    expect(JSON.stringify(await camps.getCampaignPlayers(campaignId, other))).not.toContain("voidCorruption");
  });

  it("a new character starts at step 0, whatever its starting data says", async () => {
    const created = await chars.createCharacter(player, "Bera", null, { voidCorruption: 3 });
    expect(created && typeof created === "object").toBe(true);
    if (created && typeof created === "object") expect(await step(created.id)).toBe(0);
  });
});
