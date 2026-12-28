import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// The counts capped rows but not bytes, so
// one account could still store gigabytes inside them. Now an account's data
// (its characters, and the sessions and stash of the campaigns it owns, the
// trash included) is capped at limits.accountMb. A save that makes it bigger
// over the cap is refused with 413 accountOverBudget and rolled back; a save
// that does not grow it always goes through, so an account over the cap can
// always shrink.

const who = vi.hoisted(() => ({ user: null as { id: string; isAdmin: boolean } | null }));
vi.mock("@/lib/auth/api-auth", () => ({
  sessionAuth: async () => (who.user ? { user: who.user } : null),
  apiAuth: async () => (who.user ? { user: who.user } : null),
}));

const url = process.env.TEST_DATABASE_URL;
const KB = 1024;

describe.skipIf(!url)("the data budget per account (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { eq, sql } = await import("drizzle-orm");
  const { users, campaigns, campaignItems, characters, gameSessions } = await import("@/lib/db/schema");
  const { setSettings, DEFAULT_LIMITS } = await import("@/lib/db/queries/app-settings");
  const { accountDataBytes } = await import("./data-budget");
  const characterRoute = await import("@/app/api/characters/[id]/route");
  const charactersRoute = await import("@/app/api/characters/route");
  const sessionRoute = await import("@/app/api/sessions/[id]/route");
  const sessionsRoute = await import("@/app/api/campaigns/[id]/sessions/route");
  const stashRoute = await import("@/app/api/campaigns/[id]/stash/route");
  const stashEntryRoute = await import("@/app/api/campaigns/[id]/stash/[stashId]/route");
  const controlRoute = await import("@/app/api/campaigns/[id]/characters/control/route");
  const boxRoute = await import("@/app/api/campaigns/[id]/box/route");

  let release: () => Promise<void> = async () => {};
  let me: string;
  let other: string;

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
  }, 600_000);

  const truncate = () => db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions, app_settings RESTART IDENTITY CASCADE`);

  beforeEach(async () => {
    await truncate();
    [{ id: me }, { id: other }] = await db.insert(users).values([{ name: "Me" }, { name: "Other" }]).returning({ id: users.id });
    who.user = { id: me, isAdmin: false };
  });
  afterAll(async () => {
    await truncate();
    await release();
  });

  const call = async <P extends Record<string, string>>(
    handler: (req: NextRequest, ctx: { params: Promise<P> }) => Promise<Response>,
    method: string,
    params: P,
    body?: unknown,
  ): Promise<{ status: number; body: Record<string, unknown> }> => {
    const req = new NextRequest("http://test/api", {
      method,
      headers: { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const res = await handler(req, { params: Promise.resolve(params) });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };

  /** An account at about `kb` kB: one trashed character holding it, written past the routes. */
  const fill = async (userId: string, kb: number) => {
    await db.insert(characters).values({ userId, name: "Filler", data: { background: "x".repeat(kb * KB) }, deletedAt: new Date() });
  };
  const overBudget = { status: 413, body: { code: "accountOverBudget", params: { max: 1 } } };

  it("keeps data_bytes as the CHECK counts it, and sums an account's own rows, the trash included", async () => {
    const [c] = await db.insert(campaigns).values({ userId: me, name: "Mine" }).returning({ id: campaigns.id });
    const [theirs] = await db.insert(campaigns).values({ userId: other, name: "Theirs" }).returning({ id: campaigns.id });
    await db.insert(gameSessions).values({ campaignId: c.id, userId: me, sessionNumber: 1, data: { hook: "Mist" }, deletedAt: new Date() });
    await db.insert(campaignItems).values({ campaignId: c.id, kind: "quest", data: { name: "Key" } });
    // My character in someone else's campaign is mine; theirs in mine is theirs.
    await db.insert(characters).values([
      { userId: me, name: "Aria", campaignId: theirs.id, data: { background: "Miller" } },
      { userId: other, name: "Bo", campaignId: c.id, data: { background: "Smith" } },
    ]);
    const [check] = Array.from(
      await db.execute(sql`SELECT bool_and(data_bytes = octet_length(data::text)) AS same FROM (SELECT data, data_bytes FROM characters UNION ALL SELECT data, data_bytes FROM game_sessions UNION ALL SELECT data, data_bytes FROM campaign_items) t`),
    ) as { same: boolean }[];
    expect(check.same).toBe(true);
    const expected = Array.from(
      await db.execute(sql`SELECT (
        (SELECT sum(octet_length(data::text)) FROM characters WHERE name = 'Aria')
        + (SELECT sum(octet_length(data::text)) FROM game_sessions)
        + (SELECT sum(octet_length(data::text)) FROM campaign_items))::float8 AS n`),
    ) as { n: number }[];
    expect(await accountDataBytes(db, me)).toBe(expected[0].n);

    // A write keeps the column in step.
    await db.update(characters).set({ data: { background: "Miller of the old mill" } }).where(eq(characters.name, "Aria"));
    const [aria] = await db.select({ bytes: characters.dataBytes }).from(characters).where(eq(characters.name, "Aria"));
    expect(aria.bytes).toBe(Buffer.byteLength(JSON.stringify({ background: "Miller of the old mill" }).replace(":", ": ")));
  });

  it("refuses a character save that grows the account over the budget, and lets a shrinking save through", async () => {
    await setSettings({ limits: { ...DEFAULT_LIMITS, accountMb: 1 } });
    await fill(me, 900);
    const [hero] = await db.insert(characters).values({ userId: me, name: "Hero", data: { background: "short" } }).returning({ id: characters.id });
    const id = String(hero.id);

    expect(await call(characterRoute.PUT, "PUT", { id }, { data: { background: "y".repeat(200 * KB) } })).toMatchObject(overBudget);
    const [kept] = await db.select({ data: characters.data }).from(characters).where(eq(characters.id, hero.id));
    expect(kept.data).toEqual({ background: "short" });

    // Within the budget a growing save goes through.
    expect((await call(characterRoute.PUT, "PUT", { id }, { data: { background: "y".repeat(50 * KB) } })).status).toBe(200);
    // An account past the budget: a save that grows is refused...
    await db.update(characters).set({ data: { background: "x".repeat(1100 * KB) } }).where(eq(characters.name, "Filler"));
    expect(await call(characterRoute.PUT, "PUT", { id }, { data: { background: "y".repeat(60 * KB) } })).toMatchObject(overBudget);
    // ...one that keeps the size, or shrinks it, still goes through.
    expect((await call(characterRoute.PUT, "PUT", { id }, { data: { background: "z".repeat(50 * KB) } })).status).toBe(200);
    expect((await call(characterRoute.PUT, "PUT", { id }, { data: { background: "" } })).status).toBe(200);
    expect((await call(characterRoute.PUT, "PUT", { id }, { name: "Hero the Second" })).status).toBe(200);
  });

  it("counts the row against its owner when the DM saves a player's sheet", async () => {
    await setSettings({ limits: { ...DEFAULT_LIMITS, accountMb: 1 } });
    const [c] = await db.insert(campaigns).values({ userId: me, name: "Mine" }).returning({ id: campaigns.id });
    const [bo] = await db.insert(characters).values({ userId: other, name: "Bo", campaignId: c.id, data: {} }).returning({ id: characters.id });
    // The DM's own account is over the budget; the player's is not.
    await fill(me, 1040);
    expect((await call(characterRoute.PUT, "PUT", { id: String(bo.id) }, { data: { background: "y".repeat(10 * KB) } })).status).toBe(200);
    await fill(other, 1040);
    expect(await call(characterRoute.PUT, "PUT", { id: String(bo.id) }, { data: { background: "y".repeat(20 * KB) } })).toMatchObject(overBudget);
  });

  it("refuses a session save that grows the account, with the stash entries it would create", async () => {
    await setSettings({ limits: { ...DEFAULT_LIMITS, accountMb: 1 } });
    const [c] = await db.insert(campaigns).values({ userId: me, name: "Mine" }).returning({ id: campaigns.id });
    const [s] = await db.insert(gameSessions).values({ campaignId: c.id, userId: me, sessionNumber: 1, data: { hook: "Mist" } }).returning({ id: gameSessions.id });
    await fill(me, 900);
    const id = String(s.id);

    // The NPC's text goes to a new stash entry, the hook to the session: together over the budget.
    const npc = { name: "Old Wen", description: "w".repeat(100 * KB) };
    expect(await call(sessionRoute.PUT, "PUT", { id }, { data: { hook: "h".repeat(50 * KB), npcs: [npc] } })).toMatchObject(overBudget);
    expect(await db.select().from(campaignItems)).toEqual([]);
    const [kept] = await db.select({ data: gameSessions.data }).from(gameSessions).where(eq(gameSessions.id, s.id));
    expect(kept.data).toEqual({ hook: "Mist" });

    // A save that shrinks goes through, also after the refusal, and so does one without data.
    expect((await call(sessionRoute.PUT, "PUT", { id }, { data: { hook: "" } })).status).toBe(200);
    expect((await call(sessionRoute.PUT, "PUT", { id }, { title: "The mill" })).status).toBe(200);
    // Under the budget the stash entry is created with the session's save.
    expect((await call(sessionRoute.PUT, "PUT", { id }, { data: { npcs: [{ name: "Old Wen", description: "w".repeat(10 * KB) }] } })).status).toBe(200);
    expect(await db.select({ kind: campaignItems.kind }).from(campaignItems)).toEqual([{ kind: "npc" }]);
  });

  it("refuses a stash entry that grows the account, and lets a smaller one through", async () => {
    await setSettings({ limits: { ...DEFAULT_LIMITS, accountMb: 1 } });
    const [c] = await db.insert(campaigns).values({ userId: me, name: "Mine" }).returning({ id: campaigns.id });
    await fill(me, 900);
    const params = { id: String(c.id) };

    expect(await call(stashRoute.POST, "POST", params, { kind: "quest", data: { name: "Tome", description: "t".repeat(200 * KB) } })).toMatchObject(overBudget);
    expect(await db.select().from(campaignItems)).toEqual([]);
    const made = await call(stashRoute.POST, "POST", params, { kind: "quest", data: { name: "Tome", description: "t".repeat(60 * KB) } });
    expect(made.status).toBe(201);
    const entry = { ...params, stashId: String(made.body.id) };
    expect(await call(stashEntryRoute.PUT, "PUT", entry, { data: { name: "Tome", description: "t".repeat(200 * KB) } })).toMatchObject(overBudget);
    expect((await call(stashEntryRoute.PUT, "PUT", entry, { data: { name: "Tome", description: "short" } })).status).toBe(200);
  });

  it("checks a hand-over: a new entry against the DM's budget, the grown sheet against its owner's, and leaves nothing behind when refused", async () => {
    await setSettings({ limits: { ...DEFAULT_LIMITS, accountMb: 1 } });
    const [c] = await db.insert(campaigns).values({ userId: me, name: "Mine" }).returning({ id: campaigns.id });
    const [bo] = await db.insert(characters).values({ userId: other, name: "Bo", campaignId: c.id, data: {} }).returning({ id: characters.id });
    const params = { id: String(c.id) };
    const give = (name: string, kb: number) =>
      call(controlRoute.POST, "POST", params, { action: "giveItem", characterId: bo.id, item: { name, description: "d".repeat(kb * KB) } });
    const boData = async () => (await db.select({ data: characters.data }).from(characters).where(eq(characters.id, bo.id)))[0].data;

    // The DM's account is near the budget: the new entry would pass it.
    await fill(me, 900);
    expect(await give("Tome", 200)).toMatchObject(overBudget);
    expect(await db.select().from(campaignItems)).toEqual([]);
    expect(await boData()).toEqual({});
    const equipment = { action: "giveEquipment", characterId: bo.id, equipment: { name: "Cloak", type: "misc", description: "e".repeat(200 * KB) } };
    expect(await call(controlRoute.POST, "POST", params, equipment)).toMatchObject(overBudget);
    expect(await db.select().from(campaignItems)).toEqual([]);
    // A small one goes through, entry and all.
    expect((await give("Key", 10)).status).toBe(200);
    const [key] = await db.select({ id: campaignItems.id }).from(campaignItems);
    expect(await boData()).toMatchObject({ questItems: [{ name: "Key", stashId: key.id }] });

    // The player's account is past the budget: a hand-over that grows the
    // sheet is refused, also of an entry that exists, by name or from the
    // stash. Giving what the sheet already holds changes nothing and goes through.
    await fill(other, 1040);
    const [lantern] = await db.insert(campaignItems).values({ campaignId: c.id, kind: "quest", data: { name: "Lantern", description: "l".repeat(20 * KB) } }).returning({ id: campaignItems.id });
    expect(await give("lantern", 20)).toMatchObject(overBudget);
    expect(await call(boxRoute.POST, "POST", params, { action: "handout", id: lantern.id, characterId: bo.id })).toMatchObject(overBudget);
    expect((await call(boxRoute.POST, "POST", params, { action: "handout", id: key.id, characterId: bo.id })).status).toBe(200);
    expect((await boData()).questItems).toEqual([expect.objectContaining({ name: "Key", stashId: key.id })]);
    expect(await db.select({ id: campaignItems.id }).from(campaignItems).orderBy(campaignItems.id)).toEqual([{ id: key.id }, { id: lantern.id }]);
  });

  it("checks a hand-over's new entry against the field size and the stash count, as the stash page does", async () => {
    const [c] = await db.insert(campaigns).values({ userId: me, name: "Mine" }).returning({ id: campaigns.id });
    const [bo] = await db.insert(characters).values({ userId: other, name: "Bo", campaignId: c.id, data: {} }).returning({ id: characters.id });
    const params = { id: String(c.id) };
    const give = (name: string, description: string) => call(controlRoute.POST, "POST", params, { action: "giveItem", characterId: bo.id, item: { name, description } });

    expect(await give("Tome", "t".repeat((DEFAULT_LIMITS.fieldKb + 1) * KB))).toMatchObject({
      status: 413,
      body: { code: "fieldTooLarge", params: { field: "description", max: DEFAULT_LIMITS.fieldKb } },
    });
    expect(await db.select().from(campaignItems)).toEqual([]);

    await setSettings({ limits: { ...DEFAULT_LIMITS, stashPerCampaign: 1 } });
    expect((await give("Key", "")).status).toBe(200);
    expect(await give("Map", "")).toMatchObject({ status: 409, body: { code: "tooManyStashEntries", params: { max: 1 } } });
    expect(await db.select({ name: sql<string>`${campaignItems.data}->>'name'` }).from(campaignItems)).toEqual([{ name: "Key" }]);
    // An entry that exists is given without a new one.
    expect((await give("Key", "")).status).toBe(200);
  });

  it("refuses a new character or session once the account is over the budget", async () => {
    await setSettings({ limits: { ...DEFAULT_LIMITS, accountMb: 1 } });
    const [c] = await db.insert(campaigns).values({ userId: me, name: "Mine" }).returning({ id: campaigns.id });
    expect((await call(charactersRoute.POST, "POST", {}, { name: "First" })).status).toBe(201);
    await fill(me, 1030);
    expect(await call(charactersRoute.POST, "POST", {}, { name: "Second" })).toMatchObject(overBudget);
    expect(await call(sessionsRoute.POST, "POST", { id: String(c.id) }, {})).toMatchObject(overBudget);
    expect(await db.select({ name: characters.name }).from(characters).where(eq(characters.name, "Second"))).toEqual([]);
    expect(await db.select().from(gameSessions)).toEqual([]);
    // The other account is not affected.
    who.user = { id: other, isAdmin: false };
    expect((await call(charactersRoute.POST, "POST", {}, { name: "Theirs" })).status).toBe(201);
  });
});
