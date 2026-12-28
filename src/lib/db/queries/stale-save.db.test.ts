import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// The sheet saves from a copy up to 30 s old. With the save's base the
// server merges it with what others wrote meanwhile: numbers as a change on
// top, lists that changed not at all (reported). Same setup as the other
// *.db.test.ts files.

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("saving from an older copy (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql, eq } = await import("drizzle-orm");
  const { users, campaigns, characters, campaignItems } = await import("@/lib/db/schema");
  const { CharacterDataSchema } = await import("@/lib/schemas/character");
  const { sanitizeDataPatch } = await import("@/lib/schemas/tolerant");
  const chars = await import("./characters");
  const { getRules } = await import("@/lib/domain/rules");
  const setData = (data: Record<string, unknown>) => db.update(characters).set({ data: sql`${characters.data} || ${JSON.stringify(data)}::jsonb` }).where(eq(characters.id, mira));

  let release: () => Promise<void> = async () => {};
  let dm: string;
  let player: string;
  let campaignId: number;
  let mira: number;
  let map: number;
  let key: number;

  /** What the PUT route does with the sheet's save. */
  async function save(data: Record<string, unknown>, base?: Record<string, unknown>, tried?: Record<string, unknown>, as: "player" | "dm" = "player") {
    const result = sanitizeDataPatch(CharacterDataSchema, data);
    if (!result.ok) throw new Error(`bad keys ${result.unknownKeys}`);
    const out = await chars.updateCharacter(mira, as === "dm" ? dm : player, { data: result.patch, base, tried, rules: getRules() });
    if (!out.ok) throw new Error(out.reason);
    return out;
  }
  const stored = async () => {
    const [row] = await db.select({ data: characters.data }).from(characters).where(eq(characters.id, mira));
    return row.data;
  };
  const names = (list: unknown) => (list as { name: string }[]).map((i) => i.name);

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
    [{ id: map }, { id: key }] = await db
      .insert(campaignItems)
      .values([{ campaignId, kind: "quest", data: { name: "Map", description: "" } }, { campaignId, kind: "quest", data: { name: "Key", description: "" } }])
      .returning({ id: campaignItems.id });
    [{ id: mira }] = await db
      .insert(characters)
      .values({
        userId: player, campaignId, name: "Mira", xp: 30, xpSpent: 0, attributesLocked: true,
        data: { hp: 10, maxHp: 20, gold: 4, attributes: { Strength: 5 }, questItems: [{ name: "Map", description: "", stashId: map }], relationships: [{ name: "Bo", relation: "friend", notes: "", archived: false }] },
      })
      .returning({ id: characters.id });
  });

  // A number merged with a change made meanwhile keeps the rules.
  it("lets the DM's Worthiness stay negative when it merges with a change made meanwhile", async () => {
    await setData({ worthiness: -4 });
    await save({ worthiness: -3 }, { worthiness: -2 }, undefined, "dm");
    expect((await stored()).worthiness).toBe(-5);
  });

  it("holds willpower at the rules' max, and HP at max HP after a rest healed meanwhile", async () => {
    const { max } = getRules().willpower;
    await setData({ willpower: max, hp: 20 });
    await save({ willpower: max, hp: 12 }, { willpower: max - 1, hp: 10 });
    expect(await stored()).toMatchObject({ willpower: max, hp: 20 });
  });

  it("does not write food that would land on a value the rules do not allow, and says so", async () => {
    await setData({ food: 6 });
    const out = await save({ food: 6 }, { food: 10 });
    expect(out.conflicts).toEqual(["food"]);
    expect((await stored()).food).toBe(6);
  });

  afterAll(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items RESTART IDENTITY CASCADE`);
    await release();
  });

  it("keeps the DM's damage when the sheet heals from an older copy", async () => {
    await chars.dmUpdateHp(mira, dm, campaignId, { hp: 5 });
    const out = await save({ hp: 11 }, { hp: 10 });
    expect((await stored()).hp).toBe(6);
    expect(out.ok && out.conflicts).toEqual([]);
  });

  it("does not archive from a copy that missed an item the DM handed out, and says so", async () => {
    await chars.dmGiveItem(mira, dm, campaignId, { name: "Key", description: "", stashId: key });
    const sheetSaw = { questItems: [{ name: "Map", description: "", stashId: map }], questItemsArchived: [] };
    const out = await save({ questItems: [], questItemsArchived: [{ name: "Map", description: "", stashId: map }] }, sheetSaw);
    expect(out.ok && out.conflicts.sort()).toEqual(["questItems", "questItemsArchived"]);
    const data = await stored();
    expect(names(data.questItems)).toEqual(["Map", "Key"]);
    expect(data.questItemsArchived ?? []).toEqual([]);
  });

  it("archives when nothing changed meanwhile", async () => {
    const sheetSaw = { questItems: [{ name: "Map", description: "", stashId: map }], questItemsArchived: [] };
    const out = await save({ questItems: [], questItemsArchived: [{ name: "Map", description: "", stashId: map }] }, sheetSaw);
    expect(out.ok && out.conflicts).toEqual([]);
    expect(names((await stored()).questItemsArchived)).toEqual(["Map"]);
  });

  it("does not overwrite a list someone else changed, and writes the rest of the save", async () => {
    // The MCP added a relationship (a save without base) after the sheet loaded.
    await chars.updateCharacter(mira, player, {
      data: { relationships: [{ name: "Bo", relation: "friend", notes: "", archived: false }, { name: "Ida", relation: "rival", notes: "", archived: false }] },
    });
    const out = await save({ relationships: [], gold: 5 }, { relationships: [{ name: "Bo", relation: "friend", notes: "", archived: false }], gold: 4 });
    expect(out.ok && out.conflicts).toEqual(["relationships"]);
    const data = await stored();
    expect(names(data.relationships)).toEqual(["Bo", "Ida"]);
    expect(data.gold).toBe(5);
  });

  it("merges a stat with an XP purchase made meanwhile", async () => {
    await db.update(characters).set({ attributesLocked: false }).where(eq(characters.id, mira));
    await chars.spendXp(mira, player, { attributes: { Strength: 1 } });
    await save({ attributes: { Strength: 4 } }, { attributes: { Strength: 5 } });
    expect((await stored()).attributes).toEqual({ Strength: 5 });
  });

  // A save that timed out may still have landed. The sheet then
  // sends the same change again with the same base, and with what it tried.
  it("a retried save whose first try landed neither doubles a number nor conflicts with itself", async () => {
    await db.update(characters).set({ attributesLocked: false }).where(eq(characters.id, mira));
    const before = { hp: 10, gold: 4, attributes: { Strength: 5 }, relationships: [{ name: "Bo", relation: "friend", notes: "", archived: false }] };
    const first = { hp: 11, attributes: { Strength: 6 }, relationships: [] };
    await save(first, { hp: 10, attributes: { Strength: 5 }, relationships: before.relationships }); // landed, answer lost
    const retry = await save({ ...first, gold: 6 }, { hp: 10, gold: 4, attributes: { Strength: 5 }, relationships: before.relationships }, first);
    expect(retry.ok && retry.conflicts).toEqual([]);
    const data = await stored();
    expect(data.hp).toBe(11);
    expect(data.attributes).toEqual({ Strength: 6 });
    expect(data.relationships).toEqual([]);
    expect(data.gold).toBe(6);
  });

  it("a retried save whose first try did not land still merges with the DM's change", async () => {
    await chars.dmUpdateHp(mira, dm, campaignId, { hp: 5 });
    const out = await save({ hp: 11 }, { hp: 10 }, { hp: 11 });
    expect(out.ok && out.conflicts).toEqual([]);
    expect((await stored()).hp).toBe(6);
  });

  it("writes as before without a base", async () => {
    await chars.dmUpdateHp(mira, dm, campaignId, { hp: 5 });
    await save({ hp: 11 });
    expect((await stored()).hp).toBe(11);
  });

  // Potions merge per potion, so a purchase and the DM's change of
  // another potion do not conflict (in a campaign only the DM sets the counts).
  describe("potions", () => {
    const list = [
      { id: "heal", name: "Heal", effect: "", start: 0, max: 5 },
      { id: "mana", name: "Mana", effect: "", start: 0, max: 5, cost: "1 cp", shop: "small" as const },
    ];
    async function withPotions(run: () => Promise<void>): Promise<void> {
      const { setSystem, getSystem } = await import("@/systems/runtime");
      const saved = getSystem();
      setSystem({ ...saved, potions: { potions: list } });
      try {
        await run();
      } finally {
        setSystem(saved);
      }
    }

    it("keeps a shop purchase when the DM's sheet saves a count of another potion from an older copy", () =>
      withPotions(async () => {
        const { shopAction } = await import("./shop");
        const { openFullShelf } = await import("@/lib/db/test-shop-shelf");
        await setData({ potions: { heal: 3, mana: 0 } });
        await openFullShelf(campaignId, dm, "small");
        await shopAction(mira, player, { action: "buy", kind: "potion", name: "mana", quantity: 2, expected: 2 });
        const out = await save({ potions: { heal: 2, mana: 0 } }, { potions: { heal: 3, mana: 0 } }, undefined, "dm");
        expect(out.ok && out.conflicts).toEqual([]);
        expect((await stored()).potions).toEqual({ heal: 2, mana: 2 });
      }));

    it("keeps the other potions when a save without a base sends only one", () =>
      withPotions(async () => {
        await setData({ potions: { heal: 3, mana: 2 } });
        await save({ potions: { heal: 1 } }, undefined, undefined, "dm");
        expect((await stored()).potions).toEqual({ heal: 1, mana: 2 });
      }));

    it("stores just the sent potions over a stored map that is no object", () =>
      withPotions(async () => {
        await setData({ potions: [1, 2] });
        await save({ potions: { heal: 1 } }, undefined, undefined, "dm");
        expect((await stored()).potions).toEqual({ heal: 1 });
      }));
  });

  // The per-key maps merge entry by entry in SQL (mergeKeyMaps); a stored map
  // that is no object (broken data) starts from {} instead of turning the
  // merge into an array.
  it("stores just the sent stats over a stored attributes map that is no object", async () => {
    await setData({ attributes: [1, 2] });
    await save({ attributes: { Strength: 6 } }, undefined, undefined, "dm");
    expect((await stored()).attributes).toEqual({ Strength: 6 });
  });
});
