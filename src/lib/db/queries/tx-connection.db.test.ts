import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// A transaction holds one pool connection. A read inside it that goes through
// the pool and not the transaction waits for a second one, and with every
// connection held by such a transaction nothing in the process gets one until
// Postgres ends them. So no write's transaction reads on the pool: the sheet's
// save with a base and a worn list, the data budget, and a hand-over that
// makes a stash entry. A character read takes only the stash entries the
// sheet holds and hydrates it as the whole stash did. Same setup as the other
// *.db.test.ts files; the statements are logged, as in bounded-reads.

const logged = vi.hoisted(() => [] as { sql: string; params: unknown[] }[]);
vi.mock("@/lib/db/client", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/db/client")>();
  const { drizzle } = await import("drizzle-orm/postgres-js");
  const postgres = (await import("postgres")).default;
  const schema = await import("@/lib/db/schema");
  const client = postgres(process.env.DATABASE_URL ?? "");
  return { ...real, db: drizzle(client, { schema, logger: { logQuery: (sql: string, params: unknown[]) => logged.push({ sql, params }) } }) };
});

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("no pool read inside a transaction, and only the held stash entries (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql, eq } = await import("drizzle-orm");
  const { users, campaigns, campaignPlayers, characters, campaignItems } = await import("@/lib/db/schema");
  const { CharacterDataSchema } = await import("@/lib/schemas/character");
  const { sanitizeDataPatch } = await import("@/lib/schemas/tolerant");
  const { getStashMap, hydrateCharacterData, createStashEntry } = await import("./stash");
  const { getCampaignCharacters } = await import("./campaigns");
  const chars = await import("./characters");

  let release: () => Promise<void> = async () => {};
  let dm: string;
  let player: string;
  let campaignId: number;
  let heroId: number;
  const ids: Record<string, number> = {};

  // Every call on the pool's client while a transaction's work runs. The
  // transaction's own handle is another object, so its statements are not
  // counted.
  const poolCalls = (["select", "execute", "insert", "update", "delete"] as const).map((name) => vi.spyOn(db, name));
  const poolCallCount = (): number => poolCalls.reduce((n, spy) => n + spy.mock.calls.length, 0);
  let strays = 0;
  let transactions = 0;
  const realTransaction = db.transaction.bind(db);
  vi.spyOn(db, "transaction").mockImplementation((work, config) =>
    realTransaction(async (tx) => {
      transactions += 1;
      const before = poolCallCount();
      try {
        return await work(tx);
      } finally {
        strays += poolCallCount() - before;
      }
    }, config),
  );

  /** What the PUT route does with a save. */
  async function save(data: Record<string, unknown>, base?: Record<string, unknown>) {
    const result = sanitizeDataPatch(CharacterDataSchema, data);
    if (!result.ok) throw new Error(`bad keys ${result.unknownKeys}`);
    return chars.updateCharacter(heroId, player, { data: result.patch, base });
  }

  /** The stored sheet hydrated with the whole stash, as every read did before. */
  async function withWholeStash(id: number) {
    const [row] = await db.select({ data: characters.data }).from(characters).where(eq(characters.id, id));
    return hydrateCharacterData(CharacterDataSchema.parse(row.data ?? {}), await getStashMap(campaignId));
  }

  /** The statements a call runs that read the stash. */
  async function stashReadsOf(run: () => Promise<unknown>): Promise<{ sql: string; params: unknown[] }[]> {
    logged.length = 0;
    await run();
    return logged.filter((s) => s.sql.includes('from "campaign_items"'));
  }

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
    const [{ count }] = Array.from(await db.execute(sql`SELECT count(*)::int AS count FROM characters`)) as { count: number }[];
    if (count > 0) throw new Error("TEST_DATABASE_URL must point at an empty throwaway database");
  }, 600_000);

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, app_settings RESTART IDENTITY CASCADE`);
    [{ id: dm }, { id: player }] = await db.insert(users).values([{ name: "DM" }, { name: "P" }]).returning({ id: users.id });
    [{ id: campaignId }] = await db.insert(campaigns).values({ userId: dm, name: "Test" }).returning({ id: campaigns.id });
    await db.insert(campaignPlayers).values({ campaignId, userId: player });
    const entry = async (key: string, kind: "quest" | "equipment" | "npc", data: Record<string, unknown>): Promise<void> => {
      [{ id: ids[key] }] = await db.insert(campaignItems).values({ campaignId, kind, data }).returning({ id: campaignItems.id });
    };
    await entry("map", "quest", { name: "River Map", description: "Redrawn" });
    await entry("amulet", "equipment", { name: "Moon Amulet", type: "misc", wearSlot: "necklace" });
    await entry("blade", "equipment", { name: "Frost Blade", type: "weapon", damage: "1d8", bonuses: [{ stat: "Stealth", value: 2 }] });
    await entry("unheld", "npc", { name: "Spy", description: "x".repeat(20_000) });
    await entry("other", "quest", { name: "Not held here" });
    [{ id: heroId }] = await db
      .insert(characters)
      .values({
        userId: player, campaignId, name: "Hero",
        data: {
          gold: 1,
          questItems: [{ name: "Map", description: "old", stashId: ids.map }],
          dmEquipment: [
            { name: "Amulet", type: "misc", stashId: ids.amulet },
            { name: "Blade", type: "weapon", stashId: ids.blade },
          ],
          equippedWeapons: [{ name: "Blade (DM)", damage: "1d4", bonus: "+0", range: "1", break: 0, stashId: ids.blade }],
        },
      })
      .returning({ id: characters.id });
    strays = 0;
    transactions = 0;
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, app_settings RESTART IDENTITY CASCADE`);
    await release();
  });

  it("saves with a base and a worn list, the data budget checked, all through the transaction", async () => {
    const out = await save({ gold: 2, wornItems: [{ name: "Moon Amulet", stashId: ids.amulet }], background: "grows the row" }, { gold: 1, wornItems: [], background: "" });
    expect(out).toMatchObject({ ok: true, conflicts: [] });
    expect(transactions).toBe(1);
    expect(strays).toBe(0);
    // The answer hydrates the sheet as the whole stash does.
    if (!out.ok) return;
    expect(out.character.data).toEqual(await withWholeStash(heroId));
    expect(out.character.data.wornItems).toEqual([{ name: "Moon Amulet", stashId: ids.amulet }]);
  });

  it("still refuses a save over the data budget, with the limit read in the transaction", async () => {
    await db.execute(sql`INSERT INTO app_settings (id, data) VALUES (1, ${JSON.stringify({ limits: { accountMb: 0 } })}::jsonb)`);
    const refused = save({ background: "y".repeat(2000) }, { background: "" });
    await expect(refused).rejects.toMatchObject({ status: 413, code: "accountOverBudget", params: { max: 0 } });
    expect(strays).toBe(0);
  });

  it("hands over a new piece, made as a stash entry under the limits, all through the transaction", async () => {
    const given = await chars.dmGiveEquipment(heroId, dm, campaignId, { name: "Brand New Helm", type: "armor" });
    expect(given).not.toBeNull();
    expect(transactions).toBe(1);
    expect(strays).toBe(0);
    const stash = await getStashMap(campaignId);
    expect([...stash.values()].some((r) => r.data.name === "Brand New Helm")).toBe(true);
  });

  it("creates a character and a stash entry with the data budget checked through the transaction", async () => {
    expect(await chars.createCharacter(dm, "Own", campaignId)).toMatchObject({ name: "Own" });
    expect(await createStashEntry(campaignId, "quest", { name: "Fresh Clue" })).toMatchObject({ campaignId });
    expect(transactions).toBe(2);
    expect(strays).toBe(0);
  });

  it("reads only the entries the sheet holds, and shows the sheet as the whole stash did", async () => {
    const whole = await withWholeStash(heroId);
    // The stash content reaches the sheet (the test would pass without it otherwise).
    expect(whole.questItems[0].description).toBe("Redrawn");
    expect(whole.equippedWeapons[0].name).toBe("Frost Blade (DM)");

    let viewed: Awaited<ReturnType<typeof chars.getCharacterForViewer>> = null;
    const reads = await stashReadsOf(async () => {
      viewed = await chars.getCharacterForViewer(heroId, player);
    });
    expect(viewed).toMatchObject({ data: whole });
    expect(reads).toHaveLength(1);
    expect(reads[0].params).toEqual(expect.arrayContaining([ids.map, ids.amulet, ids.blade]));
    expect(reads[0].params).not.toContain(ids.unheld);
    expect(reads[0].params).not.toContain(ids.other);

    const listReads = await stashReadsOf(async () => {
      const list = await chars.getCharactersByUser(player);
      expect(list.map((c) => c.data)).toEqual([whole]);
    });
    expect(listReads).toHaveLength(1);
    expect(listReads[0].params).not.toContain(ids.unheld);

    const partyReads = await stashReadsOf(async () => {
      const party = await getCampaignCharacters(campaignId, dm);
      expect(party?.map((c) => c.data)).toEqual([whole]);
    });
    expect(partyReads).toHaveLength(1);
    expect(partyReads[0].params).not.toContain(ids.unheld);
  });

  it("reads no stash for a sheet that holds nothing from it", async () => {
    await db.update(characters).set({ data: { gold: 3 } }).where(eq(characters.id, heroId));
    const reads = await stashReadsOf(() => chars.getCharacterForViewer(heroId, player));
    expect(reads).toHaveLength(0);
  });
});
