import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { PACK_ROW_ID_PATTERN } from "@/lib/schemas/character";

const ANY_ID = expect.stringMatching(PACK_ROW_ID_PATTERN);

// A player gives something to another character in the same campaign,
// through POST /api/characters/[id]/give against a real Postgres: the item
// leaves the giver and reaches the recipient in one transaction, the stash
// entry stays the same, and every refusal has its code and changes nothing.
//
// Needs a throwaway database with the app's schema and NOTHING else in it
// (every table is truncated). Skipped unless TEST_DATABASE_URL is set:
//   pg_dump -s -O -x -d <your db> | psql <throwaway db>
//   TEST_DATABASE_URL=postgres://... npx vitest run src/lib/db/queries/player-give.db.test.ts

const who = vi.hoisted(() => ({ user: null as { id: string; isAdmin: boolean } | null }));
vi.mock("@/lib/auth/api-auth", () => ({
  sessionAuth: async () => (who.user ? { user: who.user } : null),
  apiAuth: async () => (who.user ? { user: who.user } : null),
}));

const url = process.env.TEST_DATABASE_URL;
const KB = 1024;

describe.skipIf(!url)("a player gives an item to another character (database)", async () => {
  // Vitest still runs a skipped describe's body to collect its tests; without
  // a test database there is nothing to import.
  if (!url) return;
  // The db client reads DATABASE_URL when it is first imported.
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql, eq } = await import("drizzle-orm");
  const { users, campaigns, characters, campaignItems } = await import("@/lib/db/schema");
  const { setSettings, DEFAULT_LIMITS } = await import("@/lib/db/queries/app-settings");
  const route = await import("@/app/api/characters/[id]/give/route");
  const sheetRoute = await import("@/app/api/characters/[id]/route");

  let dm: string;
  let p1: string;
  let p2: string;
  let campaignId: number;
  /** p1's character, the giver in most tests. */
  let a: number;
  /** p2's character in the same campaign. */
  let b: number;
  let map: number;
  let blade: number;
  let ring: number;

  async function dataOf(id: number): Promise<Record<string, unknown>> {
    const [row] = await db.select({ data: characters.data }).from(characters).where(eq(characters.id, id));
    return row.data;
  }
  const setData = (id: number, data: Record<string, unknown>) => db.update(characters).set({ data }).where(eq(characters.id, id));
  /** The stored pack's rows, for their ids. */
  async function packOf(id: number): Promise<{ id?: unknown }[]> {
    const pack = (await dataOf(id)).inventory;
    return Array.isArray(pack) ? pack : [];
  }

  /** A save of the sheet, as another tab of the owner's makes it. */
  async function saveSheet(as: string, id: number, data: Record<string, unknown>): Promise<{ status: number }> {
    who.user = { id: as, isAdmin: false };
    try {
      const req = new NextRequest(`http://test/api/characters/${id}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ data }),
      });
      return { status: (await sheetRoute.PUT(req, { params: Promise.resolve({ id: String(id) }) })).status };
    } finally {
      who.user = null;
    }
  }

  async function give(as: string, from: number, body: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
    who.user = { id: as, isAdmin: false };
    try {
      const req = new NextRequest(`http://test/api/characters/${from}/give`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const res = await route.POST(req, { params: Promise.resolve({ id: String(from) }) });
      return { status: res.status, body: (await res.json()) as Record<string, unknown> };
    } finally {
      who.user = null;
    }
  }
  const quest = (name: string, stashId?: number) => ({ kind: "quest", name, ...(stashId ? { stashId } : {}) });
  const ok = { status: 200, body: { ok: true } };
  const refused = (status: number, code: string) => ({ status, body: { code } });

  let release: () => Promise<void> = async () => {};

  beforeAll(async () => {
    // Other *.db.test.ts files empty the same tables: take turns.
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
    const [{ count }] = Array.from(await db.execute(sql`SELECT count(*)::int AS count FROM characters`)) as { count: number }[];
    // Refuse to run against a database with characters in it.
    if (count > 0) throw new Error("TEST_DATABASE_URL must point at an empty throwaway database");
  }, 600_000);

  const truncate = () => db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, app_settings RESTART IDENTITY CASCADE`);

  beforeEach(async () => {
    await truncate();
    [{ id: dm }, { id: p1 }, { id: p2 }] = await db.insert(users).values([{ name: "DM" }, { name: "P1" }, { name: "P2" }]).returning({ id: users.id });
    [{ id: campaignId }] = await db.insert(campaigns).values({ userId: dm, name: "Test" }).returning({ id: campaigns.id });
    [{ id: map }, { id: blade }, { id: ring }] = await db
      .insert(campaignItems)
      .values([
        { campaignId, kind: "quest", data: { name: "Map", description: "Old map" } },
        { campaignId, kind: "equipment", data: { name: "Frost Blade", type: "weapon", damage: "1d8", maxHp: 10 } },
        { campaignId, kind: "equipment", data: { name: "Gold Ring", type: "misc", wearSlot: "ring" } },
      ])
      .returning({ id: campaignItems.id });
    [{ id: a }, { id: b }] = await db
      .insert(characters)
      .values([
        { userId: p1, campaignId, name: "Arvid", data: { questItems: [{ name: "Map", description: "Old map", stashId: map }] } },
        { userId: p2, campaignId, name: "Bo", data: {} },
      ])
      .returning({ id: characters.id });
  });

  afterAll(async () => {
    await truncate();
    await release();
  });

  it("moves a quest item: the giver loses it, the recipient has it with the same stash entry", async () => {
    expect(await give(p1, a, { toCharacterId: b, item: quest("Map", map) })).toMatchObject(ok);
    expect((await dataOf(a)).questItems).toEqual([]);
    expect((await dataOf(b)).questItems).toEqual([{ name: "Map", description: "Old map", stashId: map }]);
    // The DM's stash entry is untouched.
    expect(await db.select({ id: campaignItems.id }).from(campaignItems).where(eq(campaignItems.id, map))).toHaveLength(1);
  });

  it("an archived quest item lands in the recipient's active list", async () => {
    await setData(a, { questItems: [], questItemsArchived: [{ name: "Map", description: "", stashId: map }] });
    expect(await give(p1, a, { toCharacterId: b, item: quest("Map", map) })).toMatchObject(ok);
    expect((await dataOf(a)).questItemsArchived).toEqual([]);
    expect((await dataOf(b)).questItems).toEqual([{ name: "Map", description: "", stashId: map }]);
  });

  it("a recipient who already holds the entry keeps theirs, and the giver loses it", async () => {
    await setData(b, { questItemsArchived: [{ name: "Map", description: "", stashId: map }] });
    expect(await give(p1, a, { toCharacterId: b, item: quest("Map", map) })).toMatchObject(ok);
    expect((await dataOf(a)).questItems).toEqual([]);
    expect(await dataOf(b)).toEqual({ questItemsArchived: [{ name: "Map", description: "", stashId: map }] });
  });

  it("a request by name alone moves the held row with its stash id", async () => {
    expect(await give(p1, a, { toCharacterId: b, item: quest("Map") })).toMatchObject(ok);
    expect((await dataOf(b)).questItems).toEqual([{ name: "Map", description: "Old map", stashId: map }]);
  });

  it("moves DM equipment with its HP, and takes it out of the giver's slots", async () => {
    await setData(a, {
      dmEquipment: [
        { name: "Frost Blade", type: "weapon", damage: "1d8", hp: 4, maxHp: 10, stashId: blade },
        { name: "Gold Ring", type: "misc", wearSlot: "ring", stashId: ring },
      ],
      equippedWeapons: [{ name: "Frost Blade (DM)", damage: "1d8", stashId: blade }, { name: "Dagger" }],
      wornItems: [{ name: "Gold Ring", stashId: ring }],
    });
    expect(await give(p1, a, { toCharacterId: b, item: { kind: "equipment", name: "Frost Blade", stashId: blade } })).toMatchObject(ok);
    expect(await give(p1, a, { toCharacterId: b, item: { kind: "equipment", name: "Gold Ring", stashId: ring } })).toMatchObject(ok);
    expect(await dataOf(a)).toMatchObject({ dmEquipment: [], equippedWeapons: [{ name: "Dagger" }], wornItems: [] });
    expect((await dataOf(b)).dmEquipment).toEqual([
      { name: "Frost Blade", type: "weapon", damage: "1d8", hp: 4, maxHp: 10, stashId: blade },
      { name: "Gold Ring", type: "misc", wearSlot: "ring", stashId: ring },
    ]);
    // Nothing is worn at the recipient: putting it on is theirs to do.
    expect((await dataOf(b)).wornItems).toBeUndefined();
  });

  it("gives part of a pack stack, merging into the recipient's same row", async () => {
    await setData(a, { inventory: [{ name: "Torch", description: "", quantity: 5, id: "aaaaaaaaaaa1" }] });
    await setData(b, { inventory: [{ name: "Torch", description: "", quantity: 1 }] });
    const torch = (count?: number) => ({ toCharacterId: b, item: { kind: "inventory", rowId: "aaaaaaaaaaa1", ...(count ? { count } : {}) } });
    expect(await give(p1, a, torch(2))).toMatchObject(ok);
    // Both packs are written, so a row stored without an id gets one.
    expect((await dataOf(a)).inventory).toEqual([{ name: "Torch", description: "", quantity: 3, id: "aaaaaaaaaaa1" }]);
    expect((await dataOf(b)).inventory).toEqual([{ name: "Torch", description: "", quantity: 3, id: ANY_ID }]);
    const [{ id: recipientId }] = await packOf(b);
    expect(await give(p1, a, torch(4))).toMatchObject(refused(404, "itemNotHeld"));
    expect(await give(p1, a, torch())).toMatchObject(ok);
    expect((await dataOf(a)).inventory).toEqual([]);
    expect((await dataOf(b)).inventory).toEqual([{ name: "Torch", description: "", quantity: 6, id: recipientId }]);
  });

  it("refuses to give starting gear while the race and class step is open, and gives it as plain gear once locked", async () => {
    const sword = { id: "aaaaaaaaaaaa", name: "Sword", description: "", quantity: 1, ref: { kind: "weapon", name: "Sword" }, starting: true };
    await setData(a, { inventory: [sword] });
    const item = { toCharacterId: b, item: { kind: "inventory", rowId: sword.id } };
    const before = [await dataOf(a), await dataOf(b)];
    expect(await give(p1, a, item)).toMatchObject(refused(409, "giveStartingGearOpen"));
    expect([await dataOf(a), await dataOf(b)]).toEqual(before);

    await db.update(characters).set({ raceClassLocked: true }).where(eq(characters.id, a));
    expect(await give(p1, a, item)).toMatchObject(ok);
    expect((await dataOf(a)).inventory).toEqual([]);
    // The recipient's row is bought gear to it: a new race or class of theirs never takes it.
    expect((await dataOf(b)).inventory).toEqual([{ id: ANY_ID, name: "Sword", description: "", quantity: 1, ref: { kind: "weapon", name: "Sword" } }]);
  });

  it("never gives a free pick: an open-step giver cannot hand a free row to a locked companion (409 giveFreePick)", async () => {
    await db.update(characters).set({ raceClassLocked: true }).where(eq(characters.id, b));
    const ref = { kind: "weapon", name: "Longsword" };
    // The giver's step is open, so its sheet may write free rows.
    expect(await saveSheet(p1, a, { inventory: [{ id: "aaaaaaaaaaaa", name: "Longsword", description: "", quantity: 1, ref, free: true }] })).toEqual({ status: 200 });
    const item = { toCharacterId: b, item: { kind: "inventory", rowId: "aaaaaaaaaaaa" } };
    const before = [await dataOf(a), await dataOf(b)];
    expect(await give(p1, a, item)).toMatchObject(refused(409, "giveFreePick"));
    expect([await dataOf(a), await dataOf(b)]).toEqual(before);
    // Locking the giver's step changes nothing: a free pick never moves.
    await db.update(characters).set({ raceClassLocked: true }).where(eq(characters.id, a));
    expect(await give(p1, a, item)).toMatchObject(refused(409, "giveFreePick"));
    expect([await dataOf(a), await dataOf(b)]).toEqual(before);
  });

  it("refuses what the giver does not hold, a row id its pack does not have, and changes nothing", async () => {
    await setData(a, { questItems: [{ name: "Map", description: "", stashId: map }], inventory: [{ name: "Rope", description: "", quantity: 1, id: "aaaaaaaaaaa1" }] });
    const before = [await dataOf(a), await dataOf(b)];
    expect(await give(p1, a, { toCharacterId: b, item: { kind: "equipment", name: "Frost Blade", stashId: blade } })).toMatchObject(refused(404, "itemNotHeld"));
    expect(await give(p1, a, { toCharacterId: b, item: quest("Compass") })).toMatchObject(refused(404, "itemNotHeld"));
    // A stash id that is no entry of this campaign.
    expect(await give(p1, a, { toCharacterId: b, item: quest("Map", 999) })).toMatchObject(refused(404, "itemNotHeld"));
    expect(await give(p1, a, { toCharacterId: b, item: { kind: "inventory", rowId: "aaaaaaaaaaa9" } })).toMatchObject(refused(404, "itemNotHeld"));
    expect(await give(p1, a, { toCharacterId: b, item: { kind: "inventory", rowId: "aaaaaaaaaaa1", count: 2 } })).toMatchObject(refused(404, "itemNotHeld"));
    expect([await dataOf(a), await dataOf(b)]).toEqual(before);
  });

  it("only the owner gives: another player and the DM get 404, and nothing moves", async () => {
    expect(await give(p2, a, { toCharacterId: b, item: quest("Map", map) })).toMatchObject(refused(404, "notFound"));
    expect(await give(dm, a, { toCharacterId: b, item: quest("Map", map) })).toMatchObject(refused(404, "notFound"));
    await db.update(characters).set({ deletedAt: new Date() }).where(eq(characters.id, a));
    expect(await give(p1, a, { toCharacterId: b, item: quest("Map", map) })).toMatchObject(refused(404, "notFound"));
    expect(await give(p1, 9999, { toCharacterId: b, item: quest("Map", map) })).toMatchObject(refused(404, "notFound"));
    expect((await dataOf(b)).questItems).toBeUndefined();
  });

  it("a character in no campaign, or in a trashed one, cannot give (409)", async () => {
    await db.update(campaigns).set({ deletedAt: new Date() }).where(eq(campaigns.id, campaignId));
    expect(await give(p1, a, { toCharacterId: b, item: quest("Map", map) })).toMatchObject(refused(409, "giveNotInCampaign"));
    await db.update(characters).set({ campaignId: null }).where(eq(characters.id, a));
    expect(await give(p1, a, { toCharacterId: b, item: quest("Map", map) })).toMatchObject(refused(409, "giveNotInCampaign"));
  });

  it("the recipient must be another live character of the same campaign (400)", async () => {
    const [{ id: other }] = await db.insert(campaigns).values({ userId: dm, name: "Other" }).returning({ id: campaigns.id });
    const [{ id: elsewhere }, { id: trashed }] = await db
      .insert(characters)
      .values([
        { userId: p2, campaignId: other, name: "Cira", data: {} },
        { userId: p2, campaignId, name: "Dag", data: {}, deletedAt: new Date() },
      ])
      .returning({ id: characters.id });
    for (const to of [a, elsewhere, trashed, 9999]) {
      expect(await give(p1, a, { toCharacterId: to, item: quest("Map", map) })).toMatchObject(refused(400, "giveTargetInvalid"));
    }
    expect((await dataOf(a)).questItems).toEqual([{ name: "Map", description: "Old map", stashId: map }]);
  });

  it("refuses a body the schema does not take (400)", async () => {
    expect((await give(p1, a, { toCharacterId: b, item: { kind: "spell", name: "Fire" } })).status).toBe(400);
    expect((await give(p1, a, { toCharacterId: b, item: { kind: "inventory", rowId: "aaaaaaaaaaa1", count: 0 } })).status).toBe(400);
    // A pack row is named by its id: the old index and name alone are refused.
    expect(await give(p1, a, { toCharacterId: b, item: { kind: "inventory", index: 0, name: "Torch" } })).toMatchObject({ status: 400 });
  });

  it("counts the recipient's grown sheet against its owner's budget, and rolls the whole move back", async () => {
    await setSettings({ limits: { ...DEFAULT_LIMITS, accountMb: 1 } });
    const { accountDataBytes } = await import("@/lib/api/data-budget");
    // p2's account a kilobyte under the budget, in a character in the trash.
    const [filler] = await db.insert(characters).values({ userId: p2, name: "Filler", data: { background: "" }, deletedAt: new Date() }).returning({ id: characters.id });
    const room = 1024 * KB - (await accountDataBytes(db, p2));
    await setData(filler.id, { background: "x".repeat(room - KB) });
    await setData(a, { inventory: [{ name: "Pebble", description: "", quantity: 1, id: "aaaaaaaaaaa1" }, { name: "Tome", description: "t".repeat(2000), quantity: 1, id: "aaaaaaaaaaa2" }] });

    expect(await give(p1, a, { toCharacterId: b, item: { kind: "inventory", rowId: "aaaaaaaaaaa1" } })).toMatchObject(ok);
    const before = [await dataOf(a), await dataOf(b)];
    expect(await give(p1, a, { toCharacterId: b, item: { kind: "inventory", rowId: "aaaaaaaaaaa2" } })).toMatchObject({ status: 413, body: { code: "accountOverBudget" } });
    // Nothing moved: the giver still has it, the recipient does not.
    expect([await dataOf(a), await dataOf(b)]).toEqual(before);
  });

  it("a recipient in another campaign is refused without waiting for its row", async () => {
    const { holdInTransaction } = await import("@/lib/db/test-database-lock");
    const [{ id: other }] = await db.insert(campaigns).values({ userId: dm, name: "Other" }).returning({ id: campaigns.id });
    const [{ id: elsewhere }] = await db.insert(characters).values({ userId: p2, campaignId: other, name: "Cira", data: {} }).returning({ id: characters.id });
    const holder = await holdInTransaction(async (tx) => {
      await tx.select({ id: characters.id }).from(characters).where(eq(characters.id, elsewhere)).for("update");
    });
    try {
      const answer = await Promise.race([give(p1, a, { toCharacterId: elsewhere, item: quest("Map", map) }), new Promise<"blocked">((r) => setTimeout(() => r("blocked"), 2000))]);
      expect(answer).toMatchObject(refused(400, "giveTargetInvalid"));
    } finally {
      await holder.commit();
    }
    expect((await dataOf(a)).questItems).toEqual([{ name: "Map", description: "Old map", stashId: map }]);
  });

  // A give names a pack row by its id alone. Rows keep their ids through the move.
  describe("a pack row named by its id", () => {
    const ROPE = { name: "Rope", description: "", quantity: 1, id: "aaaaaaaaaaaa" };
    const TORCH = { name: "Torch", description: "Dry", quantity: 4, id: "bbbbbbbbbbbb", future: { lit: false } };
    const byId = (over: Record<string, unknown>) => ({ toCharacterId: b, item: { kind: "inventory", rowId: TORCH.id, ...over } });

    it("moves the row with the id after the giver's pack changed order; the giver's rest keeps its id", async () => {
      // The page read [TORCH, ROPE]; another tab moved Rope to the front.
      await setData(a, { inventory: [ROPE, TORCH] });
      await setData(b, { inventory: [{ name: "Torch", description: "Dry", quantity: 1, id: "cccccccccccc" }] });
      expect(await give(p1, a, byId({ count: 3 }))).toMatchObject(ok);
      expect((await dataOf(a)).inventory).toEqual([ROPE, { ...TORCH, quantity: 1 }]);
      // It joins the recipient's same row, which keeps its own id.
      expect((await dataOf(b)).inventory).toEqual([{ name: "Torch", description: "Dry", quantity: 4, id: "cccccccccccc" }]);
    });

    it("a new row at the recipient gets a fresh id of its own, never the giver's", async () => {
      await setData(a, { inventory: [ROPE, TORCH] });
      await setData(b, { inventory: [{ ...ROPE, id: "eeeeeeeeeeee" }] });
      expect(await give(p1, a, byId({}))).toMatchObject(ok);
      expect((await dataOf(a)).inventory).toEqual([ROPE]);
      const got = await packOf(b);
      expect(got).toEqual([{ ...ROPE, id: "eeeeeeeeeeee" }, { name: "Torch", description: "Dry", quantity: 4, id: ANY_ID }]);
      expect([TORCH.id, "eeeeeeeeeeee"]).not.toContain(got[1].id);
    });

    it("a stale tab gives the row it showed after another tab removed a row before it and added one", async () => {
      // The stale tab read [ROPE, TORCH]; the other tab's save, through the
      // sheet's PUT, removed Rope and added a Torch of its own with the same
      // name and description.
      await setData(a, { inventory: [ROPE, TORCH] });
      const other = { name: "Torch", description: "Dry", quantity: 1 };
      const saved = await saveSheet(p1, a, { inventory: [TORCH, other] });
      expect(saved.status).toBe(200);
      const [, otherId] = (await packOf(a)).map((r) => r.id);
      expect(otherId).toMatch(PACK_ROW_ID_PATTERN);
      expect(await give(p1, a, byId({ count: 2 }))).toMatchObject(ok);
      expect((await dataOf(a)).inventory).toEqual([{ ...TORCH, quantity: 2 }, { ...other, id: otherId }]);
      expect((await dataOf(b)).inventory).toEqual([{ name: "Torch", description: "Dry", quantity: 2, id: ANY_ID }]);
    });

    it("refuses a row id the giver's pack does not have, even one on another character's pack, writing nothing", async () => {
      const [{ id: third }] = await db.insert(characters).values({ userId: p2, campaignId, name: "Cira", data: { inventory: [TORCH] } }).returning({ id: characters.id });
      // Same name, another id: not the row the page meant.
      await setData(a, { inventory: [{ ...TORCH, id: "dddddddddddd" }] });
      const before = [await dataOf(a), await dataOf(b), await dataOf(third)];
      expect(await give(p1, a, byId({}))).toMatchObject(refused(404, "itemNotHeld"));
      expect([await dataOf(a), await dataOf(b), await dataOf(third)]).toEqual(before);
    });

    it("a malformed or missing row id is a 400", async () => {
      expect((await give(p1, a, byId({ rowId: "XYZ" }))).status).toBe(400);
      expect((await give(p1, a, { toCharacterId: b, item: { kind: "inventory", count: 1 } })).status).toBe(400);
    });
  });
});
