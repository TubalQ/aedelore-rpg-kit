import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// A save that puts misc DM equipment on (the
// sheet's wear button, or MCP through the same PUT) is checked on the server
// against what the character holds and the limit per sort. Same setup as the
// other *.db.test.ts files.

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("wearing misc DM equipment (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql, eq } = await import("drizzle-orm");
  const { users, campaigns, characters, campaignItems } = await import("@/lib/db/schema");
  const { CharacterDataSchema } = await import("@/lib/schemas/character");
  const { sanitizeDataPatch } = await import("@/lib/schemas/tolerant");
  const { getWearSlots } = await import("@/lib/domain/wear-slots");
  const chars = await import("./characters");

  const ringSlot = getWearSlots().find((s) => s.name === "ring");
  const ringLimit = ringSlot?.limit ?? 0;
  const ringNames = Array.from({ length: ringLimit + 1 }, (_, n) => `Ring ${n + 1}`);

  let release: () => Promise<void> = async () => {};
  let dm: string;
  let player: string;
  let campaignId: number;
  let mira: number;
  let amulet: number;

  /** What the PUT route does with a save. */
  async function save(as: string, data: Record<string, unknown>, base?: Record<string, unknown>) {
    const result = sanitizeDataPatch(CharacterDataSchema, data);
    if (!result.ok) throw new Error(`bad keys ${result.unknownKeys}`);
    return chars.updateCharacter(mira, as, { data: result.patch, base });
  }
  const worn = async (): Promise<string[]> => {
    const [row] = await db.select({ data: characters.data }).from(characters).where(eq(characters.id, mira));
    return ((row.data.wornItems ?? []) as { name: string }[]).map((w) => w.name);
  };
  const rings = (n: number) => ringNames.slice(0, n).map((name) => ({ name }));

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
    const [{ count }] = Array.from(await db.execute(sql`SELECT count(*)::int AS count FROM characters`)) as { count: number }[];
    if (count > 0) throw new Error("TEST_DATABASE_URL must point at an empty throwaway database");
  }, 600_000);

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items RESTART IDENTITY CASCADE`);
    [{ id: dm }, { id: player }] = await db.insert(users).values([{ name: "DM" }, { name: "P" }]).returning({ id: users.id });
    [{ id: campaignId }] = await db.insert(campaigns).values({ userId: dm, name: "Test" }).returning({ id: campaigns.id });
    [{ id: amulet }] = await db
      .insert(campaignItems)
      .values({ campaignId, kind: "equipment", data: { name: "Amulet", type: "misc", wearSlot: "necklace" } })
      .returning({ id: campaignItems.id });
    [{ id: mira }] = await db
      .insert(characters)
      .values({
        userId: player, campaignId, name: "Mira",
        data: {
          dmEquipment: [
            ...ringNames.map((name) => ({ name, type: "misc", wearSlot: "ring" })),
            { name: "Amulet", type: "misc", stashId: amulet },
            { name: "Blade", type: "weapon" },
          ],
        },
      })
      .returning({ id: characters.id });
  });

  afterAll(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items RESTART IDENTITY CASCADE`);
    await release();
  });

  it("puts rings on up to the limit and refuses the next, for the player and the DM", async () => {
    expect((await save(player, { wornItems: rings(ringLimit) })).ok).toBe(true);
    for (const as of [player, dm]) {
      const out = await save(as, { wornItems: rings(ringLimit + 1) });
      expect(out).toMatchObject({ ok: false, reason: "wear_slot_full", slot: "ring", labelSv: ringSlot?.labelSv, labelEn: ringSlot?.labelEn, limit: ringLimit });
    }
    expect(await worn()).toEqual(ringNames.slice(0, ringLimit));
  });

  it("refuses a weapon, and writes nothing of that save", async () => {
    expect(await save(player, { wornItems: [{ name: "Blade" }], gold: 9 })).toEqual({ ok: false, reason: "not_wearable", name: "Blade" });
    const [row] = await db.select({ data: characters.data }).from(characters).where(eq(characters.id, mira));
    expect(row.data.gold).toBeUndefined();
    expect(await worn()).toEqual([]);
  });

  it("drops a reference to something not held and writes the rest of the save", async () => {
    // The DM took the amulet back while the player's save waited: the save
    // still wears it, and its other changes must not be lost.
    await db.update(characters).set({ data: sql`${characters.data} || ${JSON.stringify({ dmEquipment: ringNames.map((name) => ({ name, type: "misc", wearSlot: "ring" })) })}::jsonb` }).where(eq(characters.id, mira));
    const out = await save(player, { wornItems: [{ name: "Amulet", stashId: amulet }, { name: "Crown" }, ...rings(1)], gold: 9 });
    expect(out.ok).toBe(true);
    const [row] = await db.select({ data: characters.data }).from(characters).where(eq(characters.id, mira));
    expect(row.data.gold).toBe(9);
    expect(await worn()).toEqual(["Ring 1"]);
  });

  it("wears one of two pieces with the same name per reference", async () => {
    const twins = [
      { name: "Torc", type: "misc", wearSlot: "necklace" },
      { name: "Torc", type: "misc", wearSlot: "necklace" },
    ];
    await db.update(characters).set({ data: sql`${characters.data} || ${JSON.stringify({ dmEquipment: twins })}::jsonb` }).where(eq(characters.id, mira));
    expect((await save(player, { wornItems: [{ name: "Torc" }] })).ok).toBe(true);
    expect(await worn()).toEqual(["Torc"]);
  });

  it("wears a stash piece by its id, and takes off freely", async () => {
    expect((await save(player, { wornItems: [{ name: "Amulet", stashId: amulet }] })).ok).toBe(true);
    expect((await save(player, { wornItems: [{ name: "Amulet", stashId: amulet }, ...rings(1)] })).ok).toBe(true);
    expect((await save(player, { wornItems: rings(1) })).ok).toBe(true);
    expect(await worn()).toEqual(["Ring 1"]);
  });

  it("checks the list a save with a base would write", async () => {
    await save(player, { wornItems: rings(ringLimit) });
    const out = await save(player, { wornItems: rings(ringLimit + 1) }, { wornItems: rings(ringLimit) });
    expect(out).toMatchObject({ ok: false, reason: "wear_slot_full", slot: "ring", labelSv: ringSlot?.labelSv, labelEn: ringSlot?.labelEn, limit: ringLimit });
  });

  it("keeps a sort already past its limit while something else changes", async () => {
    await db.update(characters).set({ data: sql`${characters.data} || ${JSON.stringify({ wornItems: rings(ringLimit + 1) })}::jsonb` }).where(eq(characters.id, mira));
    expect((await save(player, { wornItems: [...rings(ringLimit + 1), { name: "Amulet", stashId: amulet }] })).ok).toBe(true);
    expect((await save(player, { wornItems: rings(ringLimit) })).ok).toBe(true);
    expect(await worn()).toEqual(ringNames.slice(0, ringLimit));
  });
});
