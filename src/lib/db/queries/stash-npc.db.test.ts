import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// An NPC is a stash entry. Its name, role and
// description are shared by every session that places it; disposition, where
// and when, met or not stay per session. The same NPC may be placed several
// times in one session. A rename moves the links to the NPC in every session
// placing it, locked ones too, in the same transaction.
//
// Same setup as the other *.db.test.ts: an empty throwaway database with the
// app's schema, skipped unless TEST_DATABASE_URL is set.

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("NPCs in the campaign stash (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { eq, sql } = await import("drizzle-orm");
  const { users, campaigns, campaignItems, gameSessions } = await import("@/lib/db/schema");
  const { SessionDataSchema } = await import("@/lib/schemas/session");
  const { sanitizeDataPatch } = await import("@/lib/schemas/tolerant");
  const sessions = await import("./sessions");
  const stash = await import("./stash");
  const { NPC_FROM_COPY_KEY } = await import("@/lib/schemas/stash");

  type Rec = Record<string, unknown>;
  let release: () => Promise<void> = async () => {};
  let dm: string;
  let campaignId: number;
  let s1: number;
  let s2: number;
  let s3: number;

  const addSession = async (n: number, data: Rec = {}, status: "active" | "locked" = "active"): Promise<number> =>
    (await db.insert(gameSessions).values({ campaignId, userId: dm, sessionNumber: n, status, data }).returning({ id: gameSessions.id }))[0].id;

  /** What the PUT route does with a save. */
  async function save(sessionId: number, data: Rec, base?: Rec) {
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

  const stored = async (sessionId: number): Promise<Rec> =>
    (await db.select({ data: gameSessions.data }).from(gameSessions).where(eq(gameSessions.id, sessionId)))[0].data;
  const entry = async (id: number): Promise<Rec> =>
    (await db.select({ data: campaignItems.data }).from(campaignItems).where(eq(campaignItems.id, id)))[0].data;
  const npcEntries = async () => db.select().from(campaignItems).where(eq(campaignItems.kind, "npc"));

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
    const [{ n }] = Array.from(await db.execute(sql`SELECT count(*)::int AS n FROM characters`)) as { n: number }[];
    if (n > 0) throw new Error("TEST_DATABASE_URL must point at an empty throwaway database");
  }, 600_000);

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions RESTART IDENTITY CASCADE`);
    [{ id: dm }] = await db.insert(users).values({ name: "DM" }).returning({ id: users.id });
    [{ id: campaignId }] = await db.insert(campaigns).values({ userId: dm, name: "Test" }).returning({ id: campaigns.id });
    s1 = await addSession(1);
    s2 = await addSession(2);
    s3 = await addSession(3);
  });

  afterAll(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions RESTART IDENTITY CASCADE`);
    await release();
  });

  it("a new NPC card gets its own entry with the shared fields; the rest stays on the card", async () => {
    const out = await save(s1, { npcs: [{ name: "Oda", role: "Färjkarl", description: "Tar betalt i silver", disposition: "vänlig", plannedLocation: "Kajen" }] });
    const npc = out.session.data.npcs[0];
    expect(npc.stashId).toEqual(expect.any(Number));
    expect(await entry(npc.stashId!)).toEqual({ name: "Oda", role: "Färjkarl", description: "Tar betalt i silver" });
    expect(npc).toMatchObject({ disposition: "vänlig", plannedLocation: "Kajen" });
    // A second card with the same name is a new NPC: no linking on names here.
    await save(s2, { npcs: [{ name: "Oda", role: "Vakt" }] });
    expect(await npcEntries()).toHaveLength(2);
  });

  it("an edit in one session reaches every session placing the NPC, and the same NPC may stand twice in one", async () => {
    const [{ id }] = await db.insert(campaignItems).values({ campaignId, kind: "npc", data: { name: "Oda", role: "Färjkarl", description: "Gammal" } }).returning({ id: campaignItems.id });
    await save(s1, { npcs: [{ stashId: id, name: "Oda", role: "Färjkarl", description: "Gammal", day: "1" }, { stashId: id, name: "Oda", role: "Färjkarl", description: "Gammal", day: "2", disposition: "arg" }] });
    await save(s2, { npcs: [{ stashId: id, name: "Oda", role: "Färjkarl", description: "Gammal", status: "used" }] });

    const first = (await sessions.getSessionById(s1, dm))!.data.npcs;
    await save(s1, { npcs: first.map((n, i) => (i === 1 ? { ...n, description: "Ny text" } : n)) });

    expect(await entry(id)).toMatchObject({ description: "Ny text" });
    const one = (await sessions.getSessionById(s1, dm))!.data.npcs;
    expect(one.map((n) => [n.stashId, n.description, n.disposition, n.day])).toEqual([[id, "Ny text", "", "1"], [id, "Ny text", "arg", "2"]]);
    const two = (await sessions.getSessionById(s2, dm))!.data.npcs[0];
    expect(two).toMatchObject({ stashId: id, description: "Ny text", status: "used" });
    expect(await npcEntries()).toHaveLength(1);
  });

  it("a card whose name is cleared keeps its entry and writes nothing to it until a name is typed", async () => {
    const [{ id }] = await db.insert(campaignItems).values({ campaignId, kind: "npc", data: { name: "Oda", role: "", description: "" } }).returning({ id: campaignItems.id });
    const out = await save(s1, { npcs: [{ stashId: id, name: "", role: "" }] });
    expect(out.session.data.npcs[0]).toMatchObject({ stashId: id, name: "" });
    expect(await entry(id)).toMatchObject({ name: "Oda" });
    await save(s1, { npcs: [{ stashId: id, name: "Oda Färjkarl" }] });
    expect(await entry(id)).toMatchObject({ name: "Oda Färjkarl" });
    expect(await npcEntries()).toHaveLength(1);
  });

  it("a rename in the editor moves the links in every session placing the NPC, locked and trashed too, in the same save", async () => {
    const [{ id }] = await db.insert(campaignItems).values({ campaignId, kind: "npc", data: { name: "Oda", role: "", description: "" } }).returning({ id: campaignItems.id });
    const npc = { stashId: id, name: "Oda" };
    const link = { linkedType: "npc", linkedTo: "Oda" };
    await db.update(gameSessions).set({ data: { npcs: [npc], readAloud: [{ title: "Kajen", text: "", ...link }], eventLog: [{ text: "Hälsade", ...link }] } }).where(eq(gameSessions.id, s1));
    await db.update(gameSessions).set({ data: { npcs: [npc], turningPoints: [{ description: "Valet", ...link }] }, status: "locked" }).where(eq(gameSessions.id, s2));
    await db.update(gameSessions).set({ data: { npcs: [npc], eventLog: [{ text: "Sågs", ...link }] }, deletedAt: new Date() }).where(eq(gameSessions.id, s3));
    // A session where another NPC has the name: its links stay where they are.
    const s4 = await addSession(4, { npcs: [{ name: "Oda" }, npc], eventLog: [{ text: "Vilken Oda?", ...link }] });
    const s5 = await addSession(5, { eventLog: [{ text: "Annan kampanjdel", ...link }] });

    // The editor relinks its own read-aloud; the stored event log is not in the save.
    await save(s1, { npcs: [{ ...npc, name: "Oda Färjkarl" }], readAloud: [{ title: "Kajen", text: "", linkedType: "npc", linkedTo: "Oda Färjkarl" }] });

    expect(await entry(id)).toMatchObject({ name: "Oda Färjkarl" });
    const one = await stored(s1);
    expect((one.readAloud as Rec[])[0].linkedTo).toBe("Oda Färjkarl");
    expect((one.eventLog as Rec[])[0].linkedTo).toBe("Oda Färjkarl");
    const two = await stored(s2);
    expect((two.turningPoints as Rec[])[0].linkedTo).toBe("Oda Färjkarl");
    expect((two.npcs as Rec[])[0].name).toBe("Oda Färjkarl");
    expect(((await stored(s3)).eventLog as Rec[])[0].linkedTo).toBe("Oda Färjkarl");
    const four = await stored(s4);
    expect((four.eventLog as Rec[])[0].linkedTo).toBe("Oda");
    expect((four.npcs as Rec[]).map((n) => n.name)).toEqual(["Oda", "Oda Färjkarl"]);
    expect(((await stored(s5)).eventLog as Rec[])[0].linkedTo).toBe("Oda");
    // The locked session stays locked.
    const [{ status }] = await db.select({ status: gameSessions.status }).from(gameSessions).where(eq(gameSessions.id, s2));
    expect(status).toBe("locked");
  });

  it("a rename on the stash page moves the links the same way", async () => {
    const [{ id }] = await db.insert(campaignItems).values({ campaignId, kind: "npc", data: { name: "Oda", role: "", description: "" } }).returning({ id: campaignItems.id });
    await db.update(gameSessions).set({ data: { npcs: [{ stashId: id, name: "Oda" }], readAloud: [{ title: "Kajen", linkedType: "npc", linkedTo: "Oda" }] }, status: "locked" }).where(eq(gameSessions.id, s1));

    await stash.updateStashEntry(campaignId, id, { name: "Oda Färjkarl", role: "Färjkarl", description: "" });
    const one = await stored(s1);
    expect((one.readAloud as Rec[])[0].linkedTo).toBe("Oda Färjkarl");
    expect((one.npcs as Rec[])[0].name).toBe("Oda Färjkarl");
    // The player view and the DM's reads show the current text.
    expect((await sessions.getSessionById(s1, dm))!.data.npcs[0]).toMatchObject({ name: "Oda Färjkarl", role: "Färjkarl" });
  });

  it("the player view of an old, locked session shows the NPC's current description", async () => {
    const { campaignPlayers } = await import("@/lib/db/schema");
    const { getPlayerCampaignView } = await import("./campaigns");
    const { filterSessionForPlayer } = await import("@/lib/session/player-view");
    const [{ id: player }] = await db.insert(users).values({ name: "Spelare" }).returning({ id: users.id });
    await db.insert(campaignPlayers).values({ campaignId, userId: player });
    const [{ id }] = await db.insert(campaignItems).values({ campaignId, kind: "npc", data: { name: "Oda", role: "Färjkarl", description: "Ny beskrivning" } }).returning({ id: campaignItems.id });
    await db.update(gameSessions).set({ data: { npcs: [{ stashId: id, name: "Oda", description: "Gammal", status: "used" }] }, status: "locked" }).where(eq(gameSessions.id, s1));

    const view = await getPlayerCampaignView(campaignId, player);
    const first = view!.sessions.find((s) => s.id === s1)!;
    expect(filterSessionForPlayer(first.data, null, "started").npcs).toEqual([{ name: "Oda", role: "Färjkarl", description: "Ny beskrivning", disposition: "" }]);
  });

  it("lists where an NPC is, with scene and whether it was met, and places it from the stash", async () => {
    const [{ id }] = await db.insert(campaignItems).values({ campaignId, kind: "npc", data: { name: "Oda", role: "Färjkarl", description: "" } }).returning({ id: campaignItems.id });
    await db.update(gameSessions).set({
      data: {
        encounters: [{ name: "Överfarten", location: "Kajen", day: "1", time: "morning" }],
        npcs: [{ stashId: id, name: "Oda", plannedLocation: "Kajen", day: "1", time: "morning", status: "used" }],
      },
    }).where(eq(gameSessions.id, s1));

    expect(await stash.placeStashEntry(campaignId, id, { sessionId: s2, plannedLocation: "Bron", day: "3", time: null, notes: "väntar" })).toBe("placed");
    const placed = ((await stored(s2)).npcs as Rec[])[0];
    expect(placed).toMatchObject({ stashId: id, name: "Oda", role: "Färjkarl", plannedLocation: "Bron", day: "3", notes: "väntar", visibleTo: "dm", status: "unused" });

    const [listed] = await stash.listStash(campaignId);
    expect(listed.kind).toBe("npc");
    expect(listed.placements.map((p) => [p.sessionNumber, p.scene, p.met, p.found])).toEqual([[1, "Överfarten", true, null], [2, null, false, null]]);
    expect(await stash.deleteStashEntry(campaignId, id)).toBe("in_use");
  });

  it("a card edited to the text another card of the same NPC had is written, and the copies stay the same", async () => {
    const [{ id }] = await db.insert(campaignItems).values({ campaignId, kind: "npc", data: { name: "Oda", role: "A", description: "" } }).returning({ id: campaignItems.id });
    await save(s1, { npcs: [{ stashId: id, name: "Oda", role: "A" }, { stashId: id, name: "Oda", role: "A", day: "2" }] });
    // A client that edits one card only (the MCP edits one record).
    await save(s1, { npcs: [{ stashId: id, name: "Oda", role: "B" }, { stashId: id, name: "Oda", role: "A", day: "2" }] });
    expect(await entry(id)).toMatchObject({ role: "B" });
    expect(((await stored(s1)).npcs as Rec[]).map((n) => n.role)).toEqual(["B", "B"]);
    // Back to A on the first card: no stored copy may still say A and hide the edit.
    await save(s1, { npcs: [{ stashId: id, name: "Oda", role: "A" }, { stashId: id, name: "Oda", role: "B", day: "2" }] });
    expect(await entry(id)).toMatchObject({ role: "A" });
    expect(((await stored(s1)).npcs as Rec[]).map((n) => n.role)).toEqual(["A", "A"]);
  });

  it("an edit on the stash page reaches the stored copies, so an edit back to the old text in the editor is written", async () => {
    const [{ id }] = await db.insert(campaignItems).values({ campaignId, kind: "npc", data: { name: "Oda", role: "A", description: "" } }).returning({ id: campaignItems.id });
    await save(s1, { npcs: [{ stashId: id, name: "Oda", role: "A" }] });
    await save(s2, { npcs: [{ stashId: id, name: "Oda", role: "A", day: "3" }] });
    const [{ updatedAt: before }] = await db.select({ updatedAt: gameSessions.updatedAt }).from(gameSessions).where(eq(gameSessions.id, s2));

    await stash.updateStashEntry(campaignId, id, { name: "Oda", role: "B", description: "Ny" });
    expect(((await stored(s1)).npcs as Rec[]).map((n) => [n.role, n.description])).toEqual([["B", "Ny"]]);
    expect(((await stored(s2)).npcs as Rec[]).map((n) => [n.role, n.description, n.day])).toEqual([["B", "Ny", "3"]]);
    // Only the copies changed, nothing the session shows: its time of change stays.
    const [{ updatedAt: after }] = await db.select({ updatedAt: gameSessions.updatedAt }).from(gameSessions).where(eq(gameSessions.id, s2));
    expect(after).toEqual(before);
    // Placed again from the stash page: the new card has the same text as the others.
    expect(await stash.placeStashEntry(campaignId, id, { sessionId: s1, plannedLocation: "", day: null, time: null, notes: "" })).toBe("placed");
    expect(((await stored(s1)).npcs as Rec[]).map((n) => n.role)).toEqual(["B", "B"]);

    // The editor shows B on both cards; the DM sets the role back to A.
    const view = (await sessions.getSessionById(s1, dm))!.data.npcs;
    await save(s1, { npcs: view.map((n) => ({ ...n, role: "A" })) });
    expect(await entry(id)).toMatchObject({ role: "A", description: "Ny" });
    expect((await sessions.getSessionById(s1, dm))!.data.npcs.map((n) => n.role)).toEqual(["A", "A"]);
    // The other session's copies follow too, so the same edit back works there.
    expect(((await stored(s2)).npcs as Rec[]).map((n) => n.role)).toEqual(["A"]);
    const other = (await sessions.getSessionById(s2, dm))!.data.npcs;
    await save(s2, { npcs: other.map((n) => ({ ...n, role: "B" })) });
    expect(await entry(id)).toMatchObject({ role: "B" });
  });

  it("an editor that has not seen an edit on the stash page does not write its old text back", async () => {
    const [{ id }] = await db.insert(campaignItems).values({ campaignId, kind: "npc", data: { name: "Oda", role: "A", description: "" } }).returning({ id: campaignItems.id });
    await save(s1, { npcs: [{ stashId: id, name: "Oda", role: "A" }, { name: "Bo" }] });
    const open = (await sessions.getSessionById(s1, dm))!.data.npcs;
    await stash.updateStashEntry(campaignId, id, { name: "Oda", role: "B", description: "" });
    // The open editor changes another card; its copy of Oda still says A.
    await save(s1, { npcs: open.map((n, i) => (i === 1 ? { ...n, role: "Vakt" } : n)) }, { npcs: open });
    expect(await entry(id)).toMatchObject({ role: "B" });
    expect((await sessions.getSessionById(s1, dm))!.data.npcs.map((n) => n.role)).toEqual(["B", "Vakt"]);
  });

  it("a card just placed with an entry's id writes nothing to the entry and carries its text", async () => {
    const [{ id }] = await db.insert(campaignItems).values({ campaignId, kind: "npc", data: { name: "Oda", role: "Färjkarl", description: "Gammal" } }).returning({ id: campaignItems.id });
    await save(s1, { npcs: [{ stashId: id, name: "Oda", role: "Annat", description: "Från en gammal lista" }] });
    expect(await entry(id)).toEqual({ name: "Oda", role: "Färjkarl", description: "Gammal" });
    expect(((await stored(s1)).npcs as Rec[])[0]).toMatchObject({ stashId: id, role: "Färjkarl", description: "Gammal" });
  });

  it("a session's own copy of an NPC gets an entry marked for the data migration; a new card does not", async () => {
    await db.update(gameSessions).set({ data: { npcs: [{ name: "Oda", role: "Färjkarl" }] } }).where(eq(gameSessions.id, s1));
    const out = await save(s1, { npcs: [{ name: "Oda", role: "Färjkarl" }, { name: "Bo" }] });
    const [oda, bo] = out.session.data.npcs;
    expect(await entry(oda.stashId!)).toEqual({ name: "Oda", role: "Färjkarl", description: "", [NPC_FROM_COPY_KEY]: true });
    expect(await entry(bo.stashId!)).toEqual({ name: "Bo", role: "", description: "" });
    // The card never shows the mark, and an edit on the stash page keeps it.
    expect(oda).not.toHaveProperty(NPC_FROM_COPY_KEY);
    await stash.updateStashEntry(campaignId, oda.stashId!, { name: "Oda", role: "Ny", description: "" });
    expect(await entry(oda.stashId!)).toEqual({ name: "Oda", role: "Ny", description: "", [NPC_FROM_COPY_KEY]: true });
  });

  it("a save waiting for an NPC entry holds no lock on its session row: entries are locked first, as on the stash page", async () => {
    const [{ id }] = await db.insert(campaignItems).values({ campaignId, kind: "npc", data: { name: "Oda", role: "", description: "" } }).returning({ id: campaignItems.id });
    await db.update(gameSessions).set({ data: { npcs: [{ stashId: id, name: "Oda" }] } }).where(eq(gameSessions.id, s1));

    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let held!: () => void;
    const holding = new Promise<void>((r) => (held = r));
    // Stands in for the stash page's rename, which holds the entry while it moves the links.
    const holder = db.transaction(async (tx) => {
      await tx.select({ id: campaignItems.id }).from(campaignItems).where(eq(campaignItems.id, id)).for("update");
      held();
      await gate;
    });
    await holding;
    const saving = save(s1, { npcs: [{ stashId: id, name: "Oda Färjkarl" }] });
    try {
      for (let i = 0; i < 100; i++) {
        const [{ n }] = Array.from(await db.execute(sql`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`)) as { n: number }[];
        if (n > 0) break;
        await new Promise((r) => setTimeout(r, 50));
      }
      // The stash page's next step, locking the sessions that place the NPC, is not blocked.
      const free = await db
        .transaction(async (tx) => {
          await tx.execute(sql`SELECT id FROM game_sessions WHERE id = ${s1} FOR UPDATE NOWAIT`);
          return true;
        })
        .catch(() => false);
      expect(free).toBe(true);
    } finally {
      release();
      await holder;
    }
    await saving;
    expect(await entry(id)).toMatchObject({ name: "Oda Färjkarl" });
  });
});
