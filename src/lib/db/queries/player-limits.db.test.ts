import { beforeAll, beforeEach, afterAll, describe, expect, it } from "vitest";

// What a player's own requests must not get them: +50 Strength from a
// made-up weapon, or three characters in one campaign.

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("limits on a player's own saves (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql, eq } = await import("drizzle-orm");
  const { users, campaigns, campaignPlayers, characters, campaignItems } = await import("@/lib/db/schema");
  const { CharacterDataSchema } = await import("@/lib/schemas/character");
  const { sanitizeDataPatch } = await import("@/lib/schemas/tolerant");
  const { computeBonusSources } = await import("@/lib/domain/bonus-calc");
  const chars = await import("./characters");
  let release: () => Promise<void> = async () => {};
  let dm: string;
  let player: string;
  let campaignId: number;

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
  }, 600_000);
  beforeEach(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions RESTART IDENTITY CASCADE`);
    [{ id: dm }] = await db.insert(users).values({ name: "DM" }).returning({ id: users.id });
    [{ id: player }] = await db.insert(users).values({ name: "P" }).returning({ id: users.id });
    [{ id: campaignId }] = await db.insert(campaigns).values({ userId: dm, name: "C" }).returning({ id: campaigns.id });
    await db.insert(campaignPlayers).values({ campaignId, userId: player });
  });
  afterAll(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions RESTART IDENTITY CASCADE`);
    await release();
  });

  /** What the PUT route does with the sheet's save. */
  async function save(id: number, userId: string, data: Record<string, unknown>) {
    const result = sanitizeDataPatch(CharacterDataSchema, data);
    if (!result.ok) throw new Error(`bad keys ${result.unknownKeys}`);
    const out = await chars.updateCharacter(id, userId, { data: result.patch });
    if (!out.ok) throw new Error(out.reason);
    return out.character.data;
  }
  const weapon = (name: string, extra: Record<string, unknown> = {}) => ({ name, damage: "1d6", bonus: "", range: "", break: 0, ...extra });

  it("one character per player: a second one created straight into the campaign is refused", async () => {
    const first = await chars.createCharacter(player, "Aria", campaignId);
    expect(first).toMatchObject({ name: "Aria" });
    expect(await chars.createCharacter(player, "Extra1", campaignId)).toBe("one_per_campaign");
    // Outside the campaign there is no limit, and the DM may have several in their own.
    expect(await chars.createCharacter(player, "Loose", null)).toMatchObject({ name: "Loose" });
    expect(await chars.createCharacter(dm, "Npc1", campaignId)).toMatchObject({ name: "Npc1" });
    expect(await chars.createCharacter(dm, "Npc2", campaignId)).toMatchObject({ name: "Npc2" });
  });

  it("one character per player: two requests at once give one character", async () => {
    const results = await Promise.all([chars.createCharacter(player, "A", campaignId), chars.createCharacter(player, "B", campaignId)]);
    expect(results.filter((r) => r === "one_per_campaign")).toHaveLength(1);
    const rows = await db.select({ id: characters.id }).from(characters).where(eq(characters.userId, player));
    expect(rows).toHaveLength(1);
  });

  /**
   * Runs the requests while the test holds the campaign's row, until all of
   * them wait for it: each has passed its checks outside the lock by then.
   */
  const behindCampaignLock = async <T>(start: () => Promise<T>[]): Promise<T[]> => {
    const { waitForRowLockWaiters } = await import("@/lib/db/test-database-lock");
    let pending: Promise<T>[] = [];
    await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT id FROM campaigns WHERE id = ${campaignId} FOR UPDATE`);
      pending = start();
      await waitForRowLockWaiters(url, pending.length);
    });
    return Promise.all(pending);
  };
  const loose = async (name: string): Promise<number> => {
    const [{ id }] = await db.insert(characters).values({ userId: player, campaignId: null, name, data: {} }).returning({ id: characters.id });
    return id;
  };
  const inCampaign = async (): Promise<number> =>
    (await db.select({ id: characters.id }).from(characters).where(sql`${characters.userId} = ${player} and ${characters.campaignId} = ${campaignId}`)).length;

  it("one character per player: two saves moving two characters in at once give one", async () => {
    const [a, b] = [await loose("A"), await loose("B")];
    const results = await behindCampaignLock(() => [
      chars.updateCharacter(a, player, { campaignId }),
      chars.updateCharacter(b, player, { campaignId }),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok && r.reason === "one_per_campaign")).toHaveLength(1);
    expect(await inCampaign()).toBe(1);
  });

  it("one character per player: a create and a save moving one in at once give one", async () => {
    const a = await loose("A");
    const [created, moved] = await behindCampaignLock<unknown>(() => [
      chars.createCharacter(player, "B", campaignId),
      chars.updateCharacter(a, player, { campaignId }),
    ]);
    expect([created, moved].filter((r) => r === "one_per_campaign" || (typeof r === "object" && r !== null && "reason" in r && r.reason === "one_per_campaign"))).toHaveLength(1);
    expect(await inCampaign()).toBe(1);
  });

  it("one character per player: a restore and a save moving another in at once give one", async () => {
    const [{ id: trashed }] = await db
      .insert(characters)
      .values({ userId: player, campaignId, name: "X", data: {}, deletedAt: new Date() })
      .returning({ id: characters.id });
    const y = await loose("Y");
    const [restored, moved] = await behindCampaignLock<unknown>(() => [
      chars.restoreCharacter(trashed, player),
      chars.updateCharacter(y, player, { campaignId }),
    ]);
    expect(restored).not.toBeNull();
    expect(moved).toBeTruthy();
    expect(await inCampaign()).toBe(1);
  });

  it("a new sheet's data follows the player's rules: no DM equipment, no quest items, no made-up bonuses", async () => {
    const created = await chars.createCharacter(player, "Aria", null, {
      race: "Human",
      hp: 12,
      dmEquipment: [{ name: "Free Sword", type: "weapon", bonuses: [{ stat: "Strength", value: 9 }] }],
      questItems: [{ name: "Fake Map", description: "" }],
      equippedWeapons: [weapon("Testklinga", { bonuses: [{ stat: "Strength", value: 50 }] })],
    });
    if (!created || typeof created === "string") throw new Error(`not created: ${String(created)}`);
    const data = CharacterDataSchema.parse(created.data);
    expect(data.race).toBe("Human");
    expect(data.hp).toBe(12);
    expect(data.dmEquipment).toEqual([]);
    expect(data.questItems).toEqual([]);
    expect(data.equippedWeapons[0].bonuses ?? []).toEqual([]);
  });

  it("no character is created in a campaign that is in the trash", async () => {
    await db.update(campaigns).set({ deletedAt: new Date() }).where(eq(campaigns.id, campaignId));
    expect(await chars.createCharacter(player, "Aria", campaignId)).toBeNull();
  });

  it("inside a campaign only the DM renames a character", async () => {
    const [{ id }] = await db.insert(characters).values({ userId: player, campaignId, name: "Aria", data: {} }).returning({ id: characters.id });
    expect(await chars.updateCharacter(id, player, { name: "Cora" })).toEqual({ ok: false, reason: "rename_dm_only" });
    // The same name sent along with a save is no rename.
    expect(await chars.updateCharacter(id, player, { name: "Aria", data: {} })).toMatchObject({ ok: true });
    expect(await chars.updateCharacter(id, dm, { name: "Cora" })).toMatchObject({ ok: true, character: { name: "Cora" } });
    // Outside a campaign the owner renames freely.
    const [{ id: loose }] = await db.insert(characters).values({ userId: player, campaignId: null, name: "Bo", data: {} }).returning({ id: characters.id });
    expect(await chars.updateCharacter(loose, player, { name: "Bob" })).toMatchObject({ ok: true });
  });

  it("a made-up weapon with bonuses gives the player nothing", async () => {
    const [{ id }] = await db.insert(characters).values({ userId: player, campaignId, name: "Aria", data: {} }).returning({ id: characters.id });
    const data = await save(id, player, { equippedWeapons: [weapon("Testklinga", { bonuses: [{ stat: "Strength", value: 50 }] })] });
    expect(data.equippedWeapons[0].name).toBe("Testklinga");
    expect(data.equippedWeapons[0].bonuses ?? []).toEqual([]);
    expect(computeBonusSources("Strength", 0, data).equipment).toBe(0);
  });

  it("an equipped copy of DM equipment keeps the DM's bonuses, not the save's", async () => {
    const [{ id: stashId }] = await db
      .insert(campaignItems)
      .values({ campaignId, kind: "equipment", data: { name: "Flame Blade", type: "weapon", bonuses: [{ stat: "Strength", value: 2 }] } })
      .returning({ id: campaignItems.id });
    const [{ id }] = await db
      .insert(characters)
      .values({ userId: player, campaignId, name: "Aria", data: { dmEquipment: [{ name: "Flame Blade", type: "weapon", stashId }] } })
      .returning({ id: characters.id });
    const data = await save(id, player, { equippedWeapons: [weapon("Flame Blade (DM)", { stashId, bonuses: [{ stat: "Strength", value: 50 }] })] });
    expect(data.equippedWeapons[0].bonuses).toEqual([{ stat: "Strength", value: 2 }]);
    expect(computeBonusSources("Strength", 0, data).equipment).toBe(2);
  });

  it("the DM may still write an equipped copy on the player's sheet", async () => {
    const [{ id }] = await db.insert(characters).values({ userId: player, campaignId, name: "Aria", data: {} }).returning({ id: characters.id });
    const data = await save(id, dm, { equippedWeapons: [weapon("Old Sword")] });
    expect(data.equippedWeapons[0].name).toBe("Old Sword");
  });
});
