import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// The session editor and the MCP save whole lists from their own copy.
// With the save's base the server merges it with what the other wrote
// meanwhile. Same setup as the other *.db.test.ts files.

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("saving a session from an older copy (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql } = await import("drizzle-orm");
  const { users, campaigns } = await import("@/lib/db/schema");
  const { SessionDataSchema } = await import("@/lib/schemas/session");
  const { sanitizeDataPatch } = await import("@/lib/schemas/tolerant");
  const sessions = await import("./sessions");
  const stash = await import("./stash");

  let release: () => Promise<void> = async () => {};
  let dm: string;
  let campaignId: number;
  let sessionId: number;

  type Rec = Record<string, unknown>;

  /** What the PUT route does with a save. */
  async function save(data: Rec, base?: Rec, tried?: Rec) {
    const clean = (v: Rec | undefined): Rec | undefined => {
      if (!v) return undefined;
      const result = sanitizeDataPatch(SessionDataSchema, v);
      if (!result.ok) throw new Error(`bad keys ${result.unknownKeys}`);
      return result.patch;
    };
    const out = await sessions.updateSession(sessionId, dm, { data: clean(data), base: clean(base), tried: clean(tried) });
    if (!out) throw new Error("not saved");
    return out;
  }
  const read = async () => (await sessions.getSessionById(sessionId, dm))!.data;
  const names = (list: { name: string }[]) => list.map((x) => x.name);

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
    const [{ count }] = Array.from(await db.execute(sql`SELECT count(*)::int AS count FROM characters`)) as { count: number }[];
    if (count > 0) throw new Error("TEST_DATABASE_URL must point at an empty throwaway database");
  }, 600_000);

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items RESTART IDENTITY CASCADE`);
    [{ id: dm }] = await db.insert(users).values([{ name: "DM" }]).returning({ id: users.id });
    [{ id: campaignId }] = await db.insert(campaigns).values({ userId: dm, name: "Test" }).returning({ id: campaigns.id });
    sessionId = (await sessions.createSession(dm, campaignId, {}, { started: true }))!.id;
    await save({ npcs: [{ name: "Alfa" }, { name: "Beta" }], items: [{ name: "Key" }] });
  });

  afterAll(async () => {
    // Leave the tables empty: coins-migration and restore-v1-inventory-migration
    // refuse a database that still holds a campaign.
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items RESTART IDENTITY CASCADE`);
    await release();
  });

  it("keeps both changes when two copies edit different npcs (the two-tab case)", async () => {
    const tabA = await read();
    const tabB = await read();

    // Tab B renames Beta and saves.
    const b = await save({ npcs: tabB.npcs.map((n) => (n.name === "Beta" ? { ...n, name: "Beta2" } : n)) }, { npcs: tabB.npcs });
    expect(b.merged).toEqual([]);

    // Tab A, still on its old copy, writes a note on Alfa.
    const a = await save({ npcs: tabA.npcs.map((n) => (n.name === "Alfa" ? { ...n, notes: "del0 del1" } : n)) }, { npcs: tabA.npcs });
    expect(a.conflicts).toEqual([]);
    expect(a.merged).toEqual(["npcs"]);

    const now = await read();
    expect(names(now.npcs)).toEqual(["Alfa", "Beta2"]);
    expect(now.npcs[0].notes).toBe("del0 del1");
  });

  it("without a base the save replaces the list, as before", async () => {
    const old = await read();
    await save({ npcs: [...old.npcs, { name: "Gamma" }] }, { npcs: old.npcs });
    await save({ npcs: old.npcs });
    expect(names((await read()).npcs)).toEqual(["Alfa", "Beta"]);
  });

  it("does not write a list both copies changed in the same place, and says so", async () => {
    const old = await read();
    await save({ npcs: old.npcs.map((n, i) => (i === 0 ? { ...n, notes: "theirs" } : n)) }, { npcs: old.npcs });
    const mine = await save({ npcs: old.npcs.map((n, i) => (i === 0 ? { ...n, notes: "mine" } : n)), hook: "kept" }, { npcs: old.npcs, hook: old.hook });
    expect(mine.conflicts).toEqual(["npcs"]);
    const now = await read();
    expect(now.npcs[0].notes).toBe("theirs");
    // The other key of the same save is written.
    expect(now.hook).toBe("kept");
    expect(mine.session.data.npcs[0].notes).toBe("theirs");
  });

  it("an editor's stale item list keeps an item placed from the stash page meanwhile", async () => {
    const editor = await read();
    expect((await stash.listStash(campaignId)).filter((e) => e.kind === "quest").length).toBe(1);

    // Someone else adds a second item to the session.
    const other = await read();
    await save({ items: [...other.items, { name: "Map" }] }, { items: other.items });

    // The editor marks the first item found, from its copy with one item.
    const saved = await save({ items: editor.items.map((it) => ({ ...it, found: true })) }, { items: editor.items });
    expect(saved.conflicts).toEqual([]);
    const now = await read();
    expect(names(now.items)).toEqual(["Key", "Map"]);
    expect(now.items[0].found).toBe(true);
    // No second stash entry was created for the items already linked.
    expect((await stash.listStash(campaignId)).filter((e) => e.kind === "quest").map((e) => e.data.name).sort()).toEqual(["Key", "Map"]);
  });

  it("a retried save whose first try landed does not conflict with itself", async () => {
    const old = await read();
    const first = { npcs: old.npcs.map((n, i) => (i === 0 ? { ...n, notes: "abc" } : n)) };
    await save(first, { npcs: old.npcs }); // landed, but the editor never got the answer
    const retry = await save({ npcs: old.npcs.map((n, i) => (i === 0 ? { ...n, notes: "abcdef" } : n)) }, { npcs: old.npcs }, first);
    expect(retry.conflicts).toEqual([]);
    expect((await read()).npcs[0].notes).toBe("abcdef");
  });
});
