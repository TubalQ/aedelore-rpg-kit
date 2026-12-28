import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// A place is a stash entry: its name and description are shared by every
// session that visits it; day, time, visited and who sees it stay on the
// visit. Links to a place carry its id next to the name, and a rename moves
// every visit and link with the id in every session, locked and trashed ones
// too. Place names are unique in a campaign.
//
// Same setup as the other *.db.test.ts: an empty throwaway database with the
// app's schema, skipped unless TEST_DATABASE_URL is set.

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("places in the campaign stash (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { eq, sql } = await import("drizzle-orm");
  const { users, campaigns, campaignItems, gameSessions } = await import("@/lib/db/schema");
  const { SessionDataSchema } = await import("@/lib/schemas/session");
  const { sanitizeDataPatch } = await import("@/lib/schemas/tolerant");
  const { CodedHttpError } = await import("@/lib/api/http-error");
  const sessions = await import("./sessions");
  const stash = await import("./stash");

  type Rec = Record<string, unknown>;
  let release: () => Promise<void> = async () => {};
  let dm: string;
  let campaignId: number;
  let s1: number;
  let s2: number;
  let s3: number;

  const addSession = async (n: number): Promise<number> =>
    (await db.insert(gameSessions).values({ campaignId, userId: dm, sessionNumber: n, data: {} }).returning({ id: gameSessions.id }))[0].id;

  /** What the PUT route does with a save. */
  async function save(sessionId: number, data: Rec) {
    const result = sanitizeDataPatch(SessionDataSchema, data);
    if (!result.ok) throw new Error(`bad keys ${result.unknownKeys}`);
    const out = await sessions.updateSession(sessionId, dm, { data: result.patch });
    if (!out) throw new Error("not saved");
    return out;
  }

  const stored = async (sessionId: number): Promise<Rec> =>
    (await db.select({ data: gameSessions.data }).from(gameSessions).where(eq(gameSessions.id, sessionId)))[0].data;
  const changedAt = async (sessionId: number): Promise<number> =>
    (await db.select({ at: gameSessions.updatedAt }).from(gameSessions).where(eq(gameSessions.id, sessionId)))[0].at.getTime();
  const entry = async (id: number): Promise<Rec> =>
    (await db.select({ data: campaignItems.data }).from(campaignItems).where(eq(campaignItems.id, id)))[0].data;
  const placeEntries = async () => db.select().from(campaignItems).where(eq(campaignItems.kind, "place"));
  const addPlace = async (name: string, description = ""): Promise<number> =>
    (await db.insert(campaignItems).values({ campaignId, kind: "place", data: { name, description, wikiSlug: null } }).returning({ id: campaignItems.id }))[0].id;
  const codeOf = async (p: Promise<unknown>): Promise<string | null> =>
    p.then(
      () => null,
      (err: unknown) => (err instanceof CodedHttpError ? err.code : `other: ${String(err)}`),
    );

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

  it("a new visit gets its own place; a new visit with a taken name is refused, two in one save are one place", async () => {
    const out = await save(s1, { places: [{ name: "Kajen", description: "Våt sten", day: "1", visited: true }] });
    const visit = out.session.data.places[0];
    expect(visit.stashId).toEqual(expect.any(Number));
    expect(await entry(visit.stashId!)).toEqual({ name: "Kajen", description: "Våt sten", wikiSlug: null });
    expect(visit).toMatchObject({ day: "1", visited: true });

    // Taken in the campaign (in any case): pick it instead.
    expect(await codeOf(save(s2, { places: [{ name: " kajen " }] }))).toBe("placeNameTaken");
    expect(await placeEntries()).toHaveLength(1);

    const two = await save(s3, { places: [{ name: "Tornet", day: "1" }, { name: "Tornet", day: "2" }] });
    expect(two.session.data.places[0].stashId).toBe(two.session.data.places[1].stashId);
    expect(await placeEntries()).toHaveLength(2);
  });

  it("a place visited twice in one session and in another follows an edit made on one visit, without touching the others' time of change", async () => {
    const id = await addPlace("Kajen", "Gammal");
    await save(s1, { places: [{ stashId: id, name: "Kajen", day: "1" }, { stashId: id, name: "Kajen", day: "2", visited: true }] });
    await save(s2, { places: [{ stashId: id, name: "Kajen" }] });
    const before = await changedAt(s2);

    const first = (await sessions.getSessionById(s1, dm))!.data.places;
    await save(s1, { places: first.map((p, i) => (i === 1 ? { ...p, description: "Ny text" } : p)) });

    expect(await entry(id)).toMatchObject({ name: "Kajen", description: "Ny text" });
    const one = (await sessions.getSessionById(s1, dm))!.data.places;
    expect(one.map((p) => [p.stashId, p.description, p.day, p.visited])).toEqual([[id, "Ny text", "1", false], [id, "Ny text", "2", true]]);
    expect((await stored(s2)).places).toEqual([expect.objectContaining({ stashId: id, description: "Ny text" })]);
    expect(await changedAt(s2)).toBe(before);
  });

  it("links get the id of the place they name when they are saved; a scene name and an unknown name stay names", async () => {
    const id = await addPlace("Kajen");
    const out = await save(s1, {
      places: [{ stashId: id, name: "Kajen" }],
      encounters: [{ name: "Bakhållet", location: "kajen" }],
      npcs: [{ name: "Oda", plannedLocation: "Kajen" }, { name: "Bo", plannedLocation: "Bakhållet" }, { name: "Ulf", plannedLocation: "Ingenstans" }],
      readAloud: [{ title: "Dimman", linkedType: "place", linkedTo: "Kajen" }, { title: "Rösten", linkedType: "npc", linkedTo: "Oda" }],
    });
    const d = out.session.data;
    expect((await stored(s1)).encounters).toEqual([expect.objectContaining({ location: "kajen", locationRef: { id, name: "kajen" } })]);
    expect(d.npcs.map((n) => n.plannedLocationRef)).toEqual([{ id, name: "Kajen" }, null, null]);
    expect(d.readAloud.map((r) => r.linkedRef)).toEqual([{ id, name: "Kajen" }, null]);
    // Read back with the place's own name.
    expect(d.encounters[0]).toMatchObject({ location: "Kajen", locationRef: { id, name: "Kajen" } });
  });

  it("a rename on the stash page moves every visit and link with the id, in locked and trashed sessions, without moving their time of change", async () => {
    const id = await addPlace("Kajen");
    const ref = { id, name: "Kajen" };
    await db.update(gameSessions).set({ data: { places: [{ stashId: id, name: "Kajen" }], encounters: [{ name: "Bakhållet", location: "Kajen", locationRef: ref }] } }).where(eq(gameSessions.id, s1));
    await db.update(gameSessions).set({ data: { items: [{ name: "Nyckeln", plannedLocation: "Kajen", plannedLocationRef: ref }] }, status: "locked" }).where(eq(gameSessions.id, s2));
    // A ref that no longer holds (an older writer changed the name) is left alone.
    await db.update(gameSessions).set({ data: { readAloud: [{ title: "Dimman", linkedType: "place", linkedTo: "Kajen", linkedRef: ref }, { title: "Annat", linkedType: "place", linkedTo: "Torget", linkedRef: ref }] }, deletedAt: new Date() }).where(eq(gameSessions.id, s3));
    const before = await Promise.all([s1, s2, s3].map(changedAt));

    await stash.updateStashEntry(campaignId, id, { name: "Hamnen", description: "", wikiSlug: null });

    expect((await stored(s1)).places).toEqual([expect.objectContaining({ name: "Hamnen" })]);
    expect((await stored(s1)).encounters).toEqual([expect.objectContaining({ location: "Hamnen", locationRef: { id, name: "Hamnen" } })]);
    expect((await stored(s2)).items).toEqual([expect.objectContaining({ plannedLocation: "Hamnen", plannedLocationRef: { id, name: "Hamnen" } })]);
    expect(((await stored(s3)).readAloud as Rec[]).map((r) => r.linkedTo)).toEqual(["Hamnen", "Torget"]);
    expect(await Promise.all([s1, s2, s3].map(changedAt))).toEqual(before);
  });

  it("a rename of a visit in the editor renames the place and moves the links of this session and the others in the same save", async () => {
    const id = await addPlace("Kajen");
    const ref = { id, name: "Kajen" };
    await save(s1, { places: [{ stashId: id, name: "Kajen" }], npcs: [{ name: "Oda", plannedLocation: "Kajen", plannedLocationRef: ref }] });
    await db.update(gameSessions).set({ data: { encounters: [{ name: "Bakhållet", location: "Kajen", locationRef: ref }] }, status: "locked" }).where(eq(gameSessions.id, s2));

    const out = await save(s1, { places: [{ stashId: id, name: "Hamnen" }], npcs: [{ name: "Oda", plannedLocation: "Kajen", plannedLocationRef: ref }] });

    expect(await entry(id)).toMatchObject({ name: "Hamnen" });
    expect(out.session.data.npcs[0]).toMatchObject({ plannedLocation: "Hamnen", plannedLocationRef: { id, name: "Hamnen" } });
    expect((await stored(s2)).encounters).toEqual([expect.objectContaining({ location: "Hamnen" })]);
  });

  it("a rename to a name another place has is refused, on the stash page and in the editor, and nothing is written", async () => {
    const kajen = await addPlace("Kajen");
    await addPlace("Torget");
    expect(await codeOf(stash.updateStashEntry(campaignId, kajen, { name: "TORGET", description: "", wikiSlug: null }))).toBe("placeNameTaken");
    expect(await codeOf(stash.createStashEntry(campaignId, "place", { name: "Torget ", description: "", wikiSlug: null }))).toBe("placeNameTaken");
    await save(s1, { places: [{ stashId: kajen, name: "Kajen" }] });
    expect(await codeOf(save(s1, { places: [{ stashId: kajen, name: "Torget" }], hook: "Ny krok" }))).toBe("placeNameTaken");
    expect(await entry(kajen)).toMatchObject({ name: "Kajen" });
    expect((await stored(s1)).hook).toBeUndefined();
  });

  it("the refusal names the place that has the name, spelled as it is in the stash", async () => {
    await addPlace("Gamla kvarnen");
    const named = async (p: Promise<unknown>): Promise<unknown> =>
      p.then(() => null, (e: { params?: { name?: unknown } }) => e.params?.name);
    expect(await named(stash.createStashEntry(campaignId, "place", { name: "gamla kvarnen ", description: "", wikiSlug: null }))).toBe("Gamla kvarnen");
    const other = await addPlace("Torget");
    expect(await named(stash.updateStashEntry(campaignId, other, { name: "GAMLA KVARNEN", description: "", wikiSlug: null }))).toBe("Gamla kvarnen");
  });

  it("visits stored before places were in the stash stay as they are until the data migration", async () => {
    await addPlace("Kajen", "Postens text");
    await db.update(gameSessions).set({ data: { places: [{ name: "Kajen", description: "Sessionens text" }] } }).where(eq(gameSessions.id, s1));
    const out = await save(s1, { places: [{ name: "Kajen", description: "Sessionens text", visited: true }] });
    expect(out.session.data.places[0]).toMatchObject({ stashId: null, description: "Sessionens text", visited: true });
    expect(await placeEntries()).toHaveLength(1);
  });

  it("a link to a session's own copy of a place stays with that copy when a place of the same name is made and renamed", async () => {
    await db.update(gameSessions).set({ data: { places: [{ name: "Kajen" }], encounters: [{ name: "Bakhållet", location: "Kajen" }] } }).where(eq(gameSessions.id, s1));
    const made = await save(s2, { places: [{ name: "Kajen" }] });
    const id = made.session.data.places[0].stashId!;
    const first = (await sessions.getSessionById(s1, dm))!.data;
    await save(s1, { encounters: first.encounters.map((e) => ({ ...e, notes: "Vakten sover" })) });
    expect((await stored(s1)).encounters).toEqual([expect.objectContaining({ location: "Kajen", locationRef: null })]);

    await stash.updateStashEntry(campaignId, id, { name: "Hamnen", description: "", wikiSlug: null });

    const d = (await sessions.getSessionById(s1, dm))!.data;
    expect(d.places).toEqual([expect.objectContaining({ name: "Kajen", stashId: null })]);
    expect(d.encounters[0]).toMatchObject({ location: "Kajen", locationRef: null });
  });

  it("a visit of a place the session did not visit before takes the place's text and leaves the place as it is", async () => {
    const id = await addPlace("Kajen", "Postens text");
    const out = await save(s1, { places: [{ stashId: id, name: "Kajen", description: "Gammal text", day: "1" }] });
    expect(await entry(id)).toMatchObject({ name: "Kajen", description: "Postens text" });
    expect(out.session.data.places[0]).toMatchObject({ stashId: id, description: "Postens text", day: "1" });
    expect((await stored(s1)).places).toEqual([expect.objectContaining({ description: "Postens text" })]);
  });

  it("a place a trashed session links to by id is in use and cannot be deleted", async () => {
    const id = await addPlace("Kajen");
    const unused = await addPlace("Torget");
    await db.update(gameSessions).set({ data: { npcs: [{ name: "Oda", plannedLocation: "Kajen", plannedLocationRef: { id, name: "Kajen" } }] }, deletedAt: new Date() }).where(eq(gameSessions.id, s1));
    expect(await stash.deleteStashEntry(campaignId, id)).toBe("in_use");
    expect(await stash.deleteStashEntry(campaignId, unused)).toBe("deleted");
  });

  it("placing a place from the stash adds a visit; placing an item at a place links it by id", async () => {
    const id = await addPlace("Kajen", "Våt sten");
    expect(await stash.placeStashEntry(campaignId, id, { sessionId: s1, plannedLocation: "", day: "2", time: null, notes: "" })).toBe("placed");
    const [item] = await db.insert(campaignItems).values({ campaignId, kind: "quest", data: { name: "Nyckeln", description: "" } }).returning({ id: campaignItems.id });
    expect(await stash.placeStashEntry(campaignId, item.id, { sessionId: s1, plannedLocation: "Kajen", day: "2", time: null, notes: "" })).toBe("placed");
    const d = (await sessions.getSessionById(s1, dm))!.data;
    expect(d.places).toEqual([expect.objectContaining({ stashId: id, name: "Kajen", description: "Våt sten", day: "2" })]);
    expect(d.items[0].plannedLocationRef).toEqual({ id, name: "Kajen" });
    const listed = (await stash.listStash(campaignId)).find((e) => e.id === id)!;
    expect(listed.placements).toEqual([expect.objectContaining({ sessionId: s1, day: "2", visited: false, scene: null })]);
  });

  it("a save that keeps every place's text locks no other session; a save that changes a place's text locks the sessions of the campaign", async () => {
    const id = await addPlace("Kajen", "Våt sten");
    const visit = { stashId: id, name: "Kajen", description: "Våt sten" };
    await db.update(gameSessions).set({ data: { places: [visit] } }).where(eq(gameSessions.id, s1));
    await db.update(gameSessions).set({ data: { places: [visit] } }).where(eq(gameSessions.id, s2));

    // Runs the save's first step and holds its locks while the probe below looks.
    const whileLocked = async <T>(patch: Rec, probe: () => Promise<T>): Promise<T> => {
      let done!: () => void;
      const gate = new Promise<void>((r) => (done = r));
      let held!: () => void;
      const holding = new Promise<void>((r) => (held = r));
      const holder = db.transaction(async (tx) => {
        await stash.lockStashForSave(tx, s1, dm, patch);
        held();
        await gate;
      });
      await holding;
      try {
        return await probe();
      } finally {
        done();
        await holder;
      }
    };
    const free = (sessionId: number) =>
      db
        .transaction(async (tx) => {
          await tx.execute(sql`SELECT id FROM game_sessions WHERE id = ${sessionId} FOR UPDATE NOWAIT`);
          return true;
        })
        .catch(() => false);
    const probeAll = async () => [await free(s2), await free(s3)];

    expect(await whileLocked({ places: [{ ...visit, day: "3", visited: true }] }, probeAll)).toEqual([true, true]);
    expect(await whileLocked({ places: [{ ...visit, description: "Torr sten" }] }, probeAll)).toEqual([false, false]);
  });
});
