import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// Ready campaigns: an admin's campaign in the catalog is kept out of
// every list, count and play path; a published one is read and imported by
// any user as a new campaign of theirs, in one transaction.

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("ready campaigns (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { asc, eq, sql } = await import("drizzle-orm");
  const { users, campaigns, campaignItems, campaignPlayers, gameSessions } = await import("@/lib/db/schema");
  const { setSettings, DEFAULT_LIMITS } = await import("@/lib/db/queries/app-settings");
  const { CodedHttpError } = await import("@/lib/api/http-error");
  const { LOCALES } = await import("@/lib/schemas/preferences");
  const ready = await import("./ready-campaigns");
  const { getCampaignsByUser, generateShareCode } = await import("./campaigns");
  const { createCharacter } = await import("./characters");
  const { startSession, lockSession } = await import("./sessions");

  let release: () => Promise<void> = async () => {};
  let admin: string;
  let otherAdmin: string;
  let user: string;
  let published: number;
  let draft: number;
  let ordinary: number;
  let npcId: number;
  let placeId: number;

  const codeOf = async (run: () => Promise<unknown>): Promise<string> => {
    try {
      await run();
      return "ok";
    } catch (err) {
      if (err instanceof CodedHttpError) return err.code;
      throw err;
    }
  };
  const campaignsOf = async (userId: string) => db.select().from(campaigns).where(eq(campaigns.userId, userId)).orderBy(asc(campaigns.id));

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
  }, 600_000);

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions, app_settings RESTART IDENTITY CASCADE`);
    [{ id: admin }, { id: otherAdmin }, { id: user }] = await db
      .insert(users)
      .values([{ name: "Admin", isAdmin: true }, { name: "Other admin", isAdmin: true }, { name: "User" }])
      .returning({ id: users.id });
    [{ id: published }, { id: draft }, { id: ordinary }] = await db
      .insert(campaigns)
      .values([
        { userId: admin, name: "Frostnatt", description: "Ett äventyr.\n\nSpoiler.", catalogStatus: "published", catalogLang: "sv" },
        { userId: admin, name: "Utkast", catalogStatus: "draft", catalogLang: "en" },
        { userId: user, name: "Egen", shareCode: "EGEN0001" },
      ])
      .returning({ id: campaigns.id });
    // An unrelated entry first, so the copies cannot keep their ids by chance.
    await db.insert(campaignItems).values({ campaignId: ordinary, kind: "quest", data: { name: "Annat" } });
    [{ id: npcId }, { id: placeId }] = await db
      .insert(campaignItems)
      .values([
        { campaignId: published, kind: "npc", data: { name: "Mira", role: "Smed", description: "" } },
        { campaignId: published, kind: "place", data: { name: "Borgen", description: "Kall." } },
      ])
      .returning({ id: campaignItems.id });
    await db.insert(gameSessions).values([
      {
        campaignId: published,
        userId: admin,
        sessionNumber: 3,
        title: "Facklor",
        status: "locked",
        started: true,
        data: {
          hook: "Storm",
          npcs: [{ name: "Mira", stashId: npcId, plannedLocation: "Borgen", plannedLocationRef: { id: placeId, name: "Borgen" }, visibleTo: ["Bram"] }],
          places: [{ name: "Borgen", stashId: placeId, visibleTo: "all", visited: true }],
          items: [{ name: "Nyckel", givenTo: ["Bram"], visibleTo: "dm", found: true }],
          // What happened when the admin played it: not part of the planning.
          eventLog: [{ text: "Bram slog vakten", visibleTo: "all" }],
          sessionNotes: { summary: "Spelat", wentWell: "", improve: "Bram tar för mycket plats", followUp: "" },
          encounters: [{ name: "Bakhåll", status: "completed", enemies: [{ name: "Varg", hp: 0, maxHp: 12, status: "fled" }] }],
        },
      },
      { campaignId: published, userId: admin, sessionNumber: 5, title: "Vägen", data: {} },
      { campaignId: published, userId: admin, sessionNumber: 4, title: "Kastad", data: {}, deletedAt: new Date() },
    ]);
  });

  afterAll(async () => {
    await release();
  });

  it("lists and reads published ready campaigns only", async () => {
    expect((await ready.listPublishedCatalog()).map((c) => c.id)).toEqual([published]);
    expect(await ready.getReadyCampaignView(draft)).toBeNull();
    expect(await ready.getReadyCampaignView(ordinary)).toBeNull();
    const view = await ready.getReadyCampaignView(published);
    expect(view?.campaign).toMatchObject({ name: "Frostnatt", lang: "sv", sessionCount: 2 });
    expect(view?.sessions.map((s) => s.sessionNumber)).toEqual([3, 5]);
    expect(view?.stash.map((e) => e.kind)).toEqual(["npc", "place"]);
    // Nobody's character: shared with the DM alone.
    expect(view?.sessions[0].data.npcs[0].visibleTo).toBe("dm");
    // Only the planning: nothing of how it was played.
    expect(view?.sessions[0].data.eventLog).toEqual([]);
    expect(view?.sessions[0].data.sessionNotes).toEqual({ summary: "", wentWell: "", improve: "", followUp: "" });
    expect(view?.sessions[0].data.encounters[0]).toMatchObject({ status: "planned", enemies: [{ hp: 12, status: "fighting" }] });
  });

  it("offers nothing of an owner who is no longer an admin", async () => {
    await db.update(users).set({ isAdmin: false }).where(eq(users.id, admin));
    expect(await ready.listPublishedCatalog()).toEqual([]);
    expect(await ready.getReadyCampaignView(published)).toBeNull();
    expect(await codeOf(() => ready.importReadyCampaign(published, user))).toBe("readyCampaignNotFound");
  });

  it("imports a published campaign as the user's own, with fresh numbering and remapped stash ids", async () => {
    const { campaignId } = await ready.importReadyCampaign(published, user);
    const [copy] = await db.select().from(campaigns).where(eq(campaigns.id, campaignId));
    expect(copy).toMatchObject({ userId: user, name: "Frostnatt", description: "Ett äventyr.\n\nSpoiler.", shareCode: null, shopSize: null, catalogStatus: null, catalogLang: null });

    const stash = await db.select().from(campaignItems).where(eq(campaignItems.campaignId, campaignId)).orderBy(asc(campaignItems.id));
    expect(stash.map((e) => e.kind)).toEqual(["npc", "place"]);
    const [newNpc, newPlace] = stash.map((e) => e.id);
    expect([newNpc, newPlace]).not.toContain(npcId);

    const sessions = await db.select().from(gameSessions).where(eq(gameSessions.campaignId, campaignId)).orderBy(asc(gameSessions.sessionNumber));
    expect(sessions.map((s) => [s.sessionNumber, s.title, s.status, s.started, s.userId])).toEqual([
      [1, "Facklor", "active", false, user],
      [2, "Vägen", "active", false, user],
    ]);
    const data = sessions[0].data as Record<string, Array<Record<string, unknown>>>;
    expect(data.npcs[0]).toMatchObject({ stashId: newNpc, plannedLocationRef: { id: newPlace, name: "Borgen" }, visibleTo: "dm" });
    expect(data.places[0]).toMatchObject({ stashId: newPlace, visibleTo: "all" });
    expect(data.items[0]).toMatchObject({ givenTo: [], visibleTo: "dm", found: false });
    expect(data.places[0]).toMatchObject({ visited: false });
    expect(data.eventLog).toEqual([]);
    expect(data.sessionNotes).toEqual({ summary: "", wentWell: "", improve: "", followUp: "" });
    expect(data.encounters[0]).toMatchObject({ status: "planned", enemies: [{ name: "Varg", hp: 12, maxHp: 12, status: "fighting" }] });

    // The ready campaign is as it was.
    expect((await db.select().from(gameSessions).where(eq(gameSessions.campaignId, published))).length).toBe(3);
    expect((await getCampaignsByUser(user)).map((c) => c.id).sort()).toEqual([ordinary, campaignId].sort());
  });

  it("refuses a draft, an ordinary campaign and a trashed ready campaign", async () => {
    expect(await codeOf(() => ready.importReadyCampaign(draft, user))).toBe("readyCampaignNotFound");
    expect(await codeOf(() => ready.importReadyCampaign(ordinary, user))).toBe("readyCampaignNotFound");
    await db.update(campaigns).set({ deletedAt: new Date() }).where(eq(campaigns.id, published));
    expect(await codeOf(() => ready.importReadyCampaign(published, user))).toBe("readyCampaignNotFound");
    expect(await ready.listPublishedCatalog()).toEqual([]);
  });

  it("holds the campaign limit and the data budget, and then creates nothing", async () => {
    await setSettings({ limits: { ...DEFAULT_LIMITS, campaignsPerUser: 1 } });
    expect(await codeOf(() => ready.importReadyCampaign(published, user))).toBe("tooManyCampaigns");
    expect((await campaignsOf(user)).length).toBe(1);

    await setSettings({ limits: { ...DEFAULT_LIMITS, accountMb: 1 } });
    await db.update(gameSessions).set({ data: { hook: "x".repeat(1_200_000) } }).where(eq(gameSessions.sessionNumber, 5));
    expect(await codeOf(() => ready.importReadyCampaign(published, user))).toBe("accountOverBudget");
    expect((await campaignsOf(user)).length).toBe(1);
    expect((await db.select().from(campaignItems)).length).toBe(3);
  });

  it("does not count the admin's catalog against the admin's campaign limit", async () => {
    await setSettings({ limits: { ...DEFAULT_LIMITS, campaignsPerUser: 1 } });
    const { campaignId } = await ready.importReadyCampaign(published, admin);
    expect((await getCampaignsByUser(admin)).map((c) => c.id)).toEqual([campaignId]);
  });

  it("keeps a catalog campaign out of play", async () => {
    expect(await getCampaignsByUser(admin)).toEqual([]);
    const [session] = await db.select().from(gameSessions).where(eq(gameSessions.sessionNumber, 5));
    expect(await startSession(session.id, admin)).toBe("catalog");
    expect(await lockSession(session.id, admin)).toBe("catalog");
    expect(await codeOf(() => generateShareCode(published, admin))).toBe("campaignInCatalog");
    expect(await createCharacter(admin, "Hjälte", published)).toBeNull();
  });

  it("moves an admin's own campaign without players into the catalog as a draft", async () => {
    const [{ id }] = await db.insert(campaigns).values({ userId: admin, name: "Min", shareCode: "MIN00001" }).returning({ id: campaigns.id });
    await db.insert(gameSessions).values({ campaignId: id, userId: admin, sessionNumber: 1, status: "locked", started: true, data: {} });
    const moved = await ready.moveToCatalog(id, admin, "en");
    expect(moved).toMatchObject({ id, sessions: 1 });
    const [row] = await db.select().from(campaigns).where(eq(campaigns.id, id));
    expect(row).toMatchObject({ catalogStatus: "draft", catalogLang: "en", shareCode: null });
    const [s] = await db.select().from(gameSessions).where(eq(gameSessions.campaignId, id));
    expect([s.status, s.started]).toEqual(["active", false]);
    // By name: Frostnatt, Min, Utkast.
    expect((await ready.listMyCatalogCampaigns(admin)).map((c) => [c.id, c.status])).toEqual([
      [published, "published"],
      [id, "draft"],
      [draft, "draft"],
    ]);
  });

  it("refuses to move a campaign with players, another's campaign or a non-admin's", async () => {
    const [{ id }] = await db.insert(campaigns).values({ userId: admin, name: "Spelad" }).returning({ id: campaigns.id });
    await db.insert(campaignPlayers).values({ campaignId: id, userId: user });
    expect(await ready.moveToCatalog(id, admin, "sv")).toEqual({ refused: "players" });
    expect(await ready.moveToCatalog(ordinary, admin, "sv")).toEqual({ refused: "missing" });
    expect(await ready.moveToCatalog(ordinary, user, "sv")).toEqual({ refused: "notAdmin" });
    expect(await ready.moveToCatalog(draft, admin, "sv")).toEqual({ refused: "already" });
  });

  it("lets an admin set status and language of their own catalog campaign only", async () => {
    expect(await ready.updateCatalogCampaign(draft, otherAdmin, { status: "published" })).toBeNull();
    expect(await ready.updateCatalogCampaign(ordinary, user, { status: "published" })).toBeNull();
    expect(await ready.updateCatalogCampaign(draft, admin, { status: "published", lang: "sv" })).toEqual({ id: draft, status: "published", lang: "sv" });
    expect((await ready.listPublishedCatalog()).map((c) => c.id).sort()).toEqual([published, draft].sort());
  });

  it("keeps a campaign in every language the app speaks, and in no other", async () => {
    for (const lang of LOCALES) {
      expect(await ready.updateCatalogCampaign(published, admin, { lang })).toMatchObject({ lang });
      expect((await ready.listPublishedCatalog()).find((c) => c.id === published)?.lang).toBe(lang);
    }
    await expect(db.execute(sql`UPDATE campaigns SET catalog_lang = 'xx' WHERE id = ${published}`)).rejects.toThrow();
  });
});
