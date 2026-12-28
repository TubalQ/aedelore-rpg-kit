import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// What a session shares with (visibleTo) or hands
// to (givenTo) a character is keyed on its id. The migration 0012 fills in
// the ids for names stored before; saves link names to ids; reads show the
// current names. A new character that takes an old name inherits nothing,
// and the DM renaming a character moves nothing.

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("session visibility keyed on character ids (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { eq, sql } = await import("drizzle-orm");
  const { users, campaigns, campaignPlayers, characters, gameSessions } = await import("@/lib/db/schema");
  const { SessionDataSchema } = await import("@/lib/schemas/session");
  const { sanitizeDataPatch } = await import("@/lib/schemas/tolerant");
  const { filterSessionForPlayer } = await import("@/lib/session/player-view");
  const sessions = await import("./sessions");
  const { getPlayerCampaignView } = await import("./campaigns");
  const { softDeleteCharacter, updateCharacter } = await import("./characters");

  const MIGRATION = readFileSync(join(process.cwd(), "drizzle", "0012_session_character_ids.sql"), "utf8");

  type Rec = Record<string, unknown>;
  let release: () => Promise<void> = async () => {};
  let dm: string;
  let p1: string;
  let p2: string;
  let p3: string;
  let campaignId: number;
  let sessionId: number;

  const addCharacter = async (userId: string, name: string, campaign: number | null = campaignId): Promise<number> =>
    (await db.insert(characters).values({ userId, campaignId: campaign, name, data: {} }).returning({ id: characters.id }))[0].id;

  /** What the PUT route does with a save. */
  async function save(data: Rec, base?: Rec) {
    const clean = (v: Rec | undefined): Rec | undefined => {
      if (!v) return undefined;
      const result = sanitizeDataPatch(SessionDataSchema, v);
      if (!result.ok) throw new Error(`bad keys ${result.unknownKeys}`);
      return result.patch;
    };
    const out = await sessions.updateSession(sessionId, dm, { data: clean(data), base: clean(base) });
    if (!out) throw new Error("not saved");
    return out;
  }

  const stored = async (): Promise<Rec> =>
    (await db.select({ data: gameSessions.data }).from(gameSessions).where(eq(gameSessions.id, sessionId)))[0].data;

  /** Writes session data as an older version stored it, without going through the app. */
  const storeRaw = async (data: Rec): Promise<void> => {
    await db.update(gameSessions).set({ data }).where(eq(gameSessions.id, sessionId));
  };

  /** What the player sees, the way the player-view route filters it. */
  async function playerSees(userId: string): Promise<string[]> {
    const view = await getPlayerCampaignView(campaignId, userId);
    if (!view) throw new Error("not a member");
    const viewer = view.myCharacter ? { id: view.myCharacter.id, name: view.myCharacter.name } : null;
    const out = view.sessions.map((s) => filterSessionForPlayer(s.data, viewer, "started") as Record<string, { name?: string; text?: string }[]>);
    return out.flatMap((d) => [...d.npcs, ...d.items, ...d.equipment, ...d.eventLog].map((e) => e.name ?? e.text ?? ""));
  }

  const columnComment = async (): Promise<string> => {
    const [row] = Array.from(
      await db.execute(sql`SELECT col_description('game_sessions'::regclass, a.attnum) AS c FROM pg_attribute a WHERE a.attrelid = 'game_sessions'::regclass AND a.attname = 'data'`),
    ) as { c: string | null }[];
    return row?.c ?? "";
  };

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
  }, 600_000);

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions RESTART IDENTITY CASCADE`);
    [{ id: dm }, { id: p1 }, { id: p2 }, { id: p3 }] = await db
      .insert(users)
      .values([{ name: "DM" }, { name: "P1" }, { name: "P2" }, { name: "P3" }])
      .returning({ id: users.id });
    [{ id: campaignId }] = await db.insert(campaigns).values({ userId: dm, name: "C" }).returning({ id: campaigns.id });
    await db.insert(campaignPlayers).values([p1, p2, p3].map((userId) => ({ campaignId, userId })));
    sessionId = (await sessions.createSession(dm, campaignId, {}, { started: true }))!.id;
  });

  afterAll(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions RESTART IDENTITY CASCADE`);
    await release();
  });

  describe("the migration (drizzle/0012)", () => {
    it("fills in the id of every name exactly one character in the campaign has, and counts the rest", async () => {
      const aria = await addCharacter(p1, "Aria");
      const bo = await addCharacter(p2, "Bo");
      await softDeleteCharacter(bo, p2); // in the trash: still the campaign's
      const cidOld = await addCharacter(p3, "Cid");
      await softDeleteCharacter(cidOld, p3);
      await addCharacter(p3, "Cid"); // a live and a trashed Cid: ambiguous
      await addCharacter(p1, "Dan", null); // in no campaign: unknown here
      const legacy = {
        npcs: [
          { name: "Guard", visibleTo: ["Aria", "Bo", "Cid", "Ghost", "Dan"] },
          { name: "Open", visibleTo: "all" },
          { name: "Old style", visibleTo: "Aria" },
          { name: "Done before", visibleTo: ["Aria"], visibleToRefs: [{ id: 999, name: "Aria" }] },
        ],
        items: [{ name: "Map", givenTo: [" Bo "], visibleTo: "dm" }],
        eventLog: [{ text: "Secret", visibleTo: ["Aria"] }],
        hook: "unchanged",
      };
      await storeRaw(legacy);
      const [{ updatedAt: before }] = await db.select({ updatedAt: gameSessions.updatedAt }).from(gameSessions).where(eq(gameSessions.id, sessionId));

      await db.execute(sql.raw(MIGRATION));
      const data = (await stored()) as typeof legacy & Rec;

      expect(data.npcs[0]).toEqual({ ...legacy.npcs[0], visibleToRefs: [{ id: aria, name: "Aria" }, { id: bo, name: "Bo" }] });
      expect(data.npcs[1]).toEqual(legacy.npcs[1]);
      expect(data.npcs[2]).toEqual({ ...legacy.npcs[2], visibleToRefs: [{ id: aria, name: "Aria" }] });
      expect(data.npcs[3]).toEqual(legacy.npcs[3]);
      expect(data.items[0]).toEqual({ ...legacy.items[0], givenToRefs: [{ id: bo, name: "Bo" }] });
      expect(data.eventLog[0]).toEqual({ ...legacy.eventLog[0], visibleToRefs: [{ id: aria, name: "Aria" }] });
      expect(data.hook).toBe("unchanged");
      const [{ updatedAt: after }] = await db.select({ updatedAt: gameSessions.updatedAt }).from(gameSessions).where(eq(gameSessions.id, sessionId));
      expect(after).toEqual(before);
      // Linked: Aria, Bo (npc), Aria (old style), Bo (item), Aria (event). Left: Cid (ambiguous), Ghost and Dan (unknown).
      expect(await columnComment()).toContain("linked to character ids: 5; left as names: 1 ambiguous, 2 unknown.");

      // Running it again changes nothing.
      await db.execute(sql.raw(MIGRATION));
      expect(await stored()).toEqual(data);
    });

    it("leaves sessions without names, and data that is not an object, as they are", async () => {
      await storeRaw({ npcs: "broken", places: [1, null, { name: "P", visibleTo: "all" }] });
      await db.execute(sql.raw(MIGRATION));
      expect(await stored()).toEqual({ npcs: "broken", places: [1, null, { name: "P", visibleTo: "all" }] });
    });

    it("after it, a new character that takes the old name does not inherit what was shared", async () => {
      const aria = await addCharacter(p1, "Aria");
      await storeRaw({
        npcs: [{ name: "Aria's contact", status: "used", visibleTo: ["Aria"] }],
        items: [{ name: "Aria's map", givenTo: ["Aria"], visibleTo: "dm" }],
      });
      await db.execute(sql.raw(MIGRATION));
      expect(await playerSees(p1)).toEqual(["Aria's contact", "Aria's map"]);

      // The way it went in the browser: the player trashes Aria, and another
      // player creates a new Aria (the name is free again).
      await softDeleteCharacter(aria, p1);
      await addCharacter(p2, "Aria");
      expect(await playerSees(p2)).toEqual([]);
    });
  });

  describe("saving and reading", () => {
    it("a name the MCP sends gets the live character's id, so a later Aria inherits nothing", async () => {
      const aria = await addCharacter(p1, "Aria");
      await save({
        npcs: [{ name: "Contact", status: "used", visibleTo: ["Aria"] }],
        items: [{ name: "Map", givenTo: ["Aria"], visibleTo: "dm" }],
      });
      const data = (await stored()) as { npcs: Rec[]; items: Rec[] };
      expect(data.npcs[0].visibleToRefs).toEqual([{ id: aria, name: "Aria" }]);
      expect(data.items[0].givenToRefs).toEqual([{ id: aria, name: "Aria" }]);

      await softDeleteCharacter(aria, p1);
      await addCharacter(p2, "Aria");
      expect(await playerSees(p2)).toEqual([]);

      // Saving the list again (the editor sends back what it read) keeps the old id.
      const read = (await sessions.getSessionById(sessionId, dm))!.data;
      await save({ npcs: read.npcs }, { npcs: read.npcs });
      expect(await playerSees(p2)).toEqual([]);
    });

    // Who holds an item is read from the characters
    // (session-holders.db.test.ts), so only visibleTo is a list the MCP edits here.
    it("the MCP adding a name to a list keeps the id of the names that stay: the Aria in the trash, not a new Aria", async () => {
      const aria = await addCharacter(p1, "Aria");
      const bo = await addCharacter(p3, "Bo");
      await save({ npcs: [{ name: "Contact", status: "used", visibleTo: ["Aria"] }] });
      await softDeleteCharacter(aria, p1);
      await addCharacter(p2, "Aria");

      // update_npc with a name added: the MCP keeps the refs of the names that
      // stay in the list (assignPatch in mcp/src/tools/session).
      const read = (await sessions.getSessionById(sessionId, dm))!.data;
      const npcs = read.npcs.map((n) => ({ ...n, visibleTo: ["Aria", "Bo"], visibleToRefs: n.visibleToRefs.filter((r) => r.name === "Aria") }));
      await save({ npcs }, { npcs: read.npcs });

      const data = (await stored()) as { npcs: Rec[] };
      expect(data.npcs[0].visibleToRefs).toEqual([{ id: aria, name: "Aria" }, { id: bo, name: "Bo" }]);
      expect(await playerSees(p2)).toEqual([]);
      expect(await playerSees(p3)).toEqual(["Contact"]);
    });

    it("a name nobody live has stays a name, as before", async () => {
      await save({ npcs: [{ name: "Contact", status: "used", visibleTo: ["Nobody"] }] });
      const data = (await stored()) as { npcs: Rec[] };
      expect(data.npcs[0].visibleTo).toEqual(["Nobody"]);
      expect(data.npcs[0].visibleToRefs).toEqual([]);
    });

    it("the DM renaming a character moves nothing: it still sees it, shown by its new name, and the old name is no key", async () => {
      const aria = await addCharacter(p1, "Aria");
      await save({
        npcs: [{ name: "Contact", status: "used", visibleTo: ["Aria"] }],
        equipment: [{ name: "Blade", givenTo: ["Aria"], visibleTo: "dm" }],
      });
      // Aria holds the Blade (the card's holders are read from the characters).
      const [blade] = ((await stored()) as { equipment: { stashId: number }[] }).equipment;
      await db.update(characters).set({ data: { dmEquipment: [{ name: "Blade", stashId: blade.stashId }] } }).where(eq(characters.id, aria));
      const res = await updateCharacter(aria, dm, { name: "Aria the Bold" });
      expect(res.ok).toBe(true);

      // Stored as it was: nothing was moved.
      expect(((await stored()) as { npcs: Rec[] }).npcs[0].visibleTo).toEqual(["Aria"]);
      // The DM and the MCP read the current name.
      const read = (await sessions.getSessionById(sessionId, dm))!.data;
      expect(read.npcs[0].visibleTo).toEqual(["Aria the Bold"]);
      expect(read.equipment[0].givenTo).toEqual(["Aria the Bold"]);
      expect(await playerSees(p1)).toEqual(["Contact", "Blade"]);

      // Someone else takes the freed name: nothing of it.
      await addCharacter(p2, "Aria");
      expect(await playerSees(p2)).toEqual([]);

      // The editor saves on top of what it read after the rename: no conflict.
      const edited = read.npcs.map((n) => ({ ...n, description: "Knows the way" }));
      const out = await save({ npcs: edited }, { npcs: read.npcs });
      expect(out.conflicts).toEqual([]);
      expect(await playerSees(p1)).toEqual(["Contact", "Blade"]);
    });

    it("what the player view shows as received is what was handed to this character", async () => {
      const aria = await addCharacter(p1, "Aria");
      await save({ items: [{ name: "Map", givenTo: ["Aria"], visibleTo: "dm" }] });
      await softDeleteCharacter(aria, p1);
      await addCharacter(p2, "Aria");
      const view = await getPlayerCampaignView(campaignId, p2);
      const viewer = { id: view!.myCharacter!.id, name: view!.myCharacter!.name };
      const out = filterSessionForPlayer(view!.sessions[0].data, viewer, "started") as { items: unknown[] };
      expect(out.items).toEqual([]);
    });
  });
});
