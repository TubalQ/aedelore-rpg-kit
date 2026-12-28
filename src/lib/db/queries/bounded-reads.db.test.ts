import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { StashKind } from "@/lib/schemas/stash";

// The DM's session list and the stash's session picker read summaries, and
// the player view reads the party's race and class in SQL and only the stash
// entries the player is shown. The player's page reads the locked sessions as
// list entries and a locked session's content when its card is opened.
// Nothing a DM or a player sees may change: every answer here is compared
// with the read as it was before (whole rows, the whole stash, every party
// sheet), for a campaign seeded with what each read has to get right. The
// statements are logged, to show which columns they no longer read.

const who = vi.hoisted(() => ({ user: null as { id: string; isAdmin: boolean } | null }));
vi.mock("@/lib/auth/api-auth", () => ({
  sessionAuth: async () => (who.user ? { user: who.user } : null),
  apiAuth: async () => (who.user ? { user: who.user } : null),
}));

const logged = vi.hoisted(() => [] as { sql: string; params: unknown[] }[]);
vi.mock("@/lib/db/client", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/db/client")>();
  const { drizzle } = await import("drizzle-orm/postgres-js");
  const postgres = (await import("postgres")).default;
  const schema = await import("@/lib/db/schema");
  const client = postgres(process.env.DATABASE_URL ?? "");
  return { ...real, db: drizzle(client, { schema, logger: { logQuery: (sql: string, params: unknown[]) => logged.push({ sql, params }) } }) };
});

/** The statements a call runs. */
async function statementsOf(run: () => Promise<unknown>): Promise<{ sql: string; params: unknown[] }[]> {
  logged.length = 0;
  await run();
  return [...logged];
}

/** Whether a statement reads a data column whole (and not only a field of it with -> or ->>). */
const readsWholeData = (sql: string): boolean => /\bdata\b(?!"?\s*->)/.test(sql.replace(/"data"/g, "data"));

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("bounded reads of the session list and the player view (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql } = await import("drizzle-orm");
  const { users, campaigns, campaignPlayers, characters, campaignItems, gameSessions } = await import("@/lib/db/schema");
  const { getSessionsByCampaign, getSessionSummariesByCampaign } = await import("./sessions");
  const { getPlayerCampaignView } = await import("./campaigns");
  const { getStashMap, hydrateCharacterData, hydrateSessionData } = await import("./stash");
  const { getCampaignHoldings } = await import("./session-characters");
  const { withPlayerHolders } = await import("@/lib/session/holders");
  const { getCampaignRoster } = await import("./session-characters");
  const { withCurrentNames } = await import("@/lib/session/character-refs");
  const { filterSessionForPlayer } = await import("@/lib/session/player-view");
  const { SessionDataSchema } = await import("@/lib/schemas/session");
  const { CharacterDataSchema } = await import("@/lib/schemas/character");
  const { getPlayerCampaignSummaryView } = await import("./campaigns");
  const { playerSessionContent } = await import("@/lib/session/player-card");
  const { receivedLoot } = await import("@/lib/campaign/received");
  const sessionsRoute = await import("@/app/api/campaigns/[id]/sessions/route");
  const playerViewRoute = await import("@/app/api/campaigns/[id]/player-view/route");
  const playerSessionRoute = await import("@/app/api/campaigns/[id]/player-view/sessions/[sessionId]/route");

  let release: () => Promise<void> = async () => {};
  let dm: string;
  let aria: string;
  let bo: string;
  let cy: string;
  let stranger: string;
  let campaignId: number;
  let otherCampaignId: number;
  const ids: Record<string, number> = {};
  const BIG = "x".repeat(40_000);

  /** The player view as it was read before: every party sheet and the whole stash. */
  async function playerViewBefore(cid: number, playerId: string): Promise<unknown> {
    const view = await getPlayerCampaignView(cid, playerId);
    if (!view) return null;
    const partyRows = await db.execute(sql`SELECT ch.name, ch.data FROM characters ch WHERE ch.campaign_id = ${cid} AND ch.deleted_at IS NULL ORDER BY ch.name`);
    const party = Array.from(partyRows).map((r) => {
      const d = r.data as Record<string, unknown> | null;
      return { name: r.name as string, race: (d?.race as string) ?? null, class: (d?.class as string) ?? null };
    });
    const [myChar] = Array.from(
      await db.execute(sql`SELECT ch.id, ch.name, ch.xp, ch.xp_spent, ch.data FROM characters ch WHERE ch.campaign_id = ${cid} AND ch.user_id = ${playerId} AND ch.deleted_at IS NULL LIMIT 1`),
    );
    const [stash, roster, holdings] = await Promise.all([getStashMap(cid), getCampaignRoster(cid), getCampaignHoldings([cid])]);
    const myData = myChar ? hydrateCharacterData(CharacterDataSchema.safeParse(myChar.data ?? {}).data ?? CharacterDataSchema.parse({}), stash) : null;
    const sessionRows = await db.execute(sql`
      SELECT gs.id, gs.session_number, gs.title, gs.date, gs.status, gs.data FROM game_sessions gs
      WHERE gs.campaign_id = ${cid} AND gs.deleted_at IS NULL AND (gs.status = 'locked' OR gs.started)
      ORDER BY gs.session_number`);
    const myCharacter = myChar
      ? {
          id: myChar.id as number,
          name: myChar.name as string,
          xp: (myChar.xp as number) ?? 0,
          xpSpent: (myChar.xp_spent as number) ?? 0,
          held: {
            items: (myData?.questItems ?? []).map((q) => ({ name: q.name, description: q.description })),
            equipment: (myData?.dmEquipment ?? []).map((e) => ({ name: e.name, type: e.type, rarity: e.rarity ?? null })),
          },
        }
      : null;
    const viewer = myCharacter ? { id: myCharacter.id, name: myCharacter.name } : null;
    return JSON.parse(
      JSON.stringify({
        campaign: view.campaign,
        party,
        myCharacter,
        sessions: Array.from(sessionRows).map((r) => ({
          id: r.id as number,
          sessionNumber: r.session_number as number,
          title: r.title as string | null,
          date: r.date as string | null,
          status: r.status as string,
          state: r.status === "locked" ? "locked" : "started",
          // Holders as the players are shown them: read from the characters (withPlayerHolders).
          data: filterSessionForPlayer(
            withPlayerHolders(
              withCurrentNames(hydrateSessionData(SessionDataSchema.safeParse(r.data ?? {}).data ?? SessionDataSchema.parse({}), stash), roster),
              holdings.get(cid) ?? [],
            ),
            viewer, r.status === "locked" ? "locked" : "started",
          ),
        })),
      }),
    );
  }

  async function getJson<P extends { id: string }>(
    route: { GET: (req: NextRequest, ctx: { params: Promise<P>  }) => Promise<Response> },
    path: string,
    as: string,
    params?: P,
  ): Promise<{ status: number; body: unknown }> {
    who.user = { id: as, isAdmin: false };
    const res = await route.GET(new NextRequest(`http://test${path}`), { params: Promise.resolve(params ?? ({ id: String(campaignId) } as P)) });
    return { status: res.status, body: await res.json() };
  }

  type BeforeView = {
    sessions: { id: number; sessionNumber: number; title: string | null; date: string | null; status: string; data: Record<string, unknown> }[];
  };

  /**
   * The player's page's view as it was made from the whole view before: each
   * session's icons from its content, what it gave the character as the page
   * picked it (givenToMe), and the data of the newest active session only.
   */
  function summaryBefore(view: BeforeView): unknown {
    const mine = (list: unknown): unknown[] => ((list ?? []) as { givenToMe?: boolean }[]).filter((e) => e.givenToMe === true);
    return {
      ...view,
      sessions: view.sessions.map((s) => {
        const c = playerSessionContent(s.data);
        return {
          ...s,
          shows: { readAloud: c.readAloud.length > 0, places: c.places.length > 0, npcs: c.npcs.length > 0, rewards: c.items.length > 0 || c.equipment.length > 0 },
          received: { items: mine(s.data.items), equipment: mine(s.data.equipment) },
          data: s.status === "locked" ? null : s.data,
        };
      }),
    };
  }

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions RESTART IDENTITY CASCADE`);
    [{ id: dm }, { id: aria }, { id: bo }, { id: cy }, { id: stranger }] = await db
      .insert(users)
      .values([{ name: "DM" }, { name: "A" }, { name: "B" }, { name: "C" }, { name: "S" }])
      .returning({ id: users.id });
    [{ id: campaignId }, { id: otherCampaignId }] = await db
      .insert(campaigns)
      .values([{ userId: dm, name: "Campaign" }, { userId: stranger, name: "Elsewhere" }])
      .returning({ id: campaigns.id });
    await db.insert(campaignPlayers).values([aria, bo, cy].map((userId) => ({ campaignId, userId })));

    const entry = async (key: string, kind: StashKind, data: Record<string, unknown>, cid = campaignId): Promise<void> => {
      [{ id: ids[key] }] = await db.insert(campaignItems).values({ campaignId: cid, kind, data }).returning({ id: campaignItems.id });
    };
    await entry("mapShown", "quest", { name: "Map of Now", description: "Current text" });
    await entry("keyHidden", "quest", { name: "Secret Key", description: "DM only" });
    await entry("bladeGiven", "equipment", { name: "Frost Blade", type: "weapon", rarity: "rare", damage: "1d8", description: "Cold" });
    await entry("lootHidden", "equipment", { name: "Planned Loot", type: "misc" });
    await entry("cloakForBo", "equipment", { name: "Bo's Cloak", type: "armor" });
    await entry("ferryman", "npc", { name: "Ferryman", role: "Guide", description: "Now he speaks" });
    await entry("npcUnused", "npc", { name: "Spy", role: "Hidden", description: "Not met" });
    await entry("harbor", "place", { name: "Harbor", description: "Salt and tar" });
    await entry("mill", "place", { name: "New Mill", description: "Rebuilt" });
    await entry("cave", "place", { name: "Cave", description: "Planned only" });
    await entry("heldMap", "quest", { name: "Held Map", description: "In the bag" });
    await entry("heldRing", "equipment", { name: "Ring of Now", type: "misc", rarity: "rare" });
    await entry("foreign", "quest", { name: "Not this campaign" }, otherCampaignId);

    const [{ id: ariaId }] = await db
      .insert(characters)
      .values({
        userId: aria,
        campaignId,
        name: "Aria",
        xp: 12,
        xpSpent: 3,
        data: {
          race: "Human",
          class: "Warrior",
          notes: BIG,
          questItems: [{ name: "Held Map (old)", description: "", stashId: ids.heldMap }, { name: "Plain Note", description: "Own" }],
          // The blade the DM handed over in session 1: a give writes the character too.
          dmEquipment: [{ name: "Ring of Then", type: "misc", stashId: ids.heldRing }, { name: "Old Blade", type: "weapon", stashId: ids.bladeGiven }],
        },
      })
      .returning({ id: characters.id });
    const [{ id: boId }] = await db
      .insert(characters)
      .values({ userId: bo, campaignId, name: "Bo", data: { race: "Elf", notes: BIG } })
      .returning({ id: characters.id });
    await db.insert(characters).values([
      { userId: cy, campaignId, name: "Cy", data: {} },
      { userId: dm, campaignId, name: "Gone", data: { race: "Dwarf" }, deletedAt: new Date() },
    ]);
    ids.ariaChar = ariaId;
    ids.boChar = boId;

    const session1 = {
      hook: "The ferry",
      prolog: "Rain",
      dmNotes: [{ text: BIG, timestamp: "t" }],
      npcs: [
        { stashId: ids.ferryman, name: "Ferryman", role: "Old role", description: "Old text", status: "used", visibleTo: "all", disposition: "friendly" },
        { stashId: ids.npcUnused, name: "Spy", status: "unused" },
      ],
      places: [
        { stashId: ids.harbor, name: "Harbor", description: "Old salt", ownDescription: "Wet", visited: true },
        { stashId: ids.cave, name: "Cave", visited: false },
      ],
      encounters: [
        { name: "Ambush", location: "Old Mill", locationRef: { id: ids.mill, name: "Old Mill" }, status: "started", day: "1", time: "dusk", enemies: [{ name: "Wolf", notes: BIG }] },
        { name: "Cave fight", location: "Cave", locationRef: { id: ids.cave, name: "Cave" }, status: "planned" },
        "not an encounter",
      ],
      items: [
        { stashId: ids.mapShown, name: "Map of Then", description: "Old text", found: true },
        { stashId: ids.keyHidden, name: "Secret Key", found: false, visibleTo: "dm" },
        { stashId: ids.foreign, name: "Foreign copy", found: true },
      ],
      equipment: [
        { stashId: ids.bladeGiven, name: "Old Blade", type: "weapon", givenTo: ["Arya"], givenToRefs: [{ id: ids.ariaChar, name: "Arya" }] },
        { stashId: ids.lootHidden, name: "Planned Loot" },
        { stashId: ids.cloakForBo, name: "Cloak", type: "armor", visibleTo: ["Bo"], visibleToRefs: [{ id: ids.boChar, name: "Bo" }] },
      ],
      eventLog: [{ text: "Left port", timestamp: "1" }, { text: "DM aside", timestamp: "2", visibleTo: "dm" }],
      sessionNotes: { summary: "They crossed", followUp: "The mill", wentWell: "pace", improve: "maps" },
    };
    await db.insert(gameSessions).values([
      { campaignId, userId: dm, sessionNumber: 1, title: "Crossing", date: "2026-11-01", status: "locked", data: session1 },
      {
        campaignId,
        userId: dm,
        sessionNumber: 2,
        title: null,
        status: "locked",
        data: { npcs: "bad", items: [1, { name: "Loose", found: true }], readAloud: [{ title: "Gate", text: "Open", read: true }], turningPoints: [{ description: "Oath" }] },
      },
      // Planned: the players do not see it.
      { campaignId, userId: dm, sessionNumber: 3, title: "Older active", status: "active", started: false, data: { encounters: { name: "not a list" } } },
      {
        campaignId,
        userId: dm,
        sessionNumber: 4,
        title: "Tonight",
        date: "2026-11-29",
        status: "active",
        data: {
          encounters: [{ name: "At the mill", location: "Old Mill", locationRef: { id: ids.mill, name: "Old Mill" }, status: "completed" }, { name: "Later", day: 2 }],
          // Handed to Aria tonight, with no stash entry: the summary lists it under session 4.
          items: [{ name: "Torch", description: "Lit", found: true, givenTo: ["Aria"], givenToRefs: [{ id: ids.ariaChar, name: "Aria" }] }],
          dmNotes: [{ text: BIG, timestamp: "t" }],
        },
      },
      { campaignId, userId: dm, sessionNumber: 5, title: "Trashed", status: "locked", data: session1, deletedAt: new Date() },
    ]);
  }, 600_000);

  afterAll(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions RESTART IDENTITY CASCADE`);
    await release();
  });

  describe("the session list", () => {
    it("gives each session's columns and scenes as the whole rows have them", async () => {
      const full = await getSessionsByCampaign(campaignId, dm);
      const summaries = await getSessionSummariesByCampaign(campaignId, dm);
      expect(summaries).toEqual(
        full.map((s) => ({
          id: s.id,
          campaignId: s.campaignId,
          sessionNumber: s.sessionNumber,
          title: s.title,
          date: s.date,
          status: s.status,
          started: s.started,
          createdAt: s.createdAt,
          updatedAt: s.updatedAt,
          encounters: s.data.encounters.map((e) => ({ name: e.name, location: e.location, locationRef: e.locationRef, day: e.day, time: e.time })),
        })),
      );
      // The seed's cases are in it: the trashed session is not, a scene shows
      // its place's current name, an element that is not a scene is left out,
      // and a list that is not a list is empty.
      expect(summaries.map((s) => [s.sessionNumber, s.title, s.encounters.map((e) => `${e.name}@${e.location}`)])).toEqual([
        [1, "Crossing", ["Ambush@New Mill", "Cave fight@Cave"]],
        [2, "", []],
        [3, "Older active", []],
        [4, "Tonight", ["At the mill@New Mill", "Later@"]],
      ]);
      expect(summaries[3].encounters[1].day).toBe("2");
    });

    it("reads no session data and no stash content into the app", async () => {
      const statements = await statementsOf(() => getSessionSummariesByCampaign(campaignId, dm));
      expect(statements.length).toBeGreaterThan(0);
      expect(statements.filter((s) => readsWholeData(s.sql)).map((s) => s.sql)).toEqual([]);
      // The whole rows (the MCP's read) did read it, so the check sees a whole read.
      const fullStatements = await statementsOf(() => getSessionsByCampaign(campaignId, dm));
      expect(fullStatements.some((s) => readsWholeData(s.sql))).toBe(true);
    });

    it("answers ?view=summary with the summaries and no view with the whole rows, only to the DM", async () => {
      const path = `/api/campaigns/${campaignId}/sessions`;
      const summary = await getJson(sessionsRoute, `${path}?view=summary`, dm);
      expect(summary).toEqual({ status: 200, body: JSON.parse(JSON.stringify(await getSessionSummariesByCampaign(campaignId, dm))) });
      const full = await getJson(sessionsRoute, path, dm);
      expect(full).toEqual({ status: 200, body: JSON.parse(JSON.stringify(await getSessionsByCampaign(campaignId, dm))) });
      expect((full.body as { data: unknown }[])[0].data).toBeDefined();
      // Only the DM: a member gets 404, as on the campaign's other routes.
      expect((await getJson(sessionsRoute, `${path}?view=summary`, aria)).status).toBe(404);
      expect((await getJson(sessionsRoute, `${path}?view=everything`, dm)).status).toBe(400);
    });

    it("answers ?ids= with only those live sessions of the campaign, in either view, only to the DM", async () => {
      const path = `/api/campaigns/${campaignId}/sessions`;
      const all = await getSessionsByCampaign(campaignId, dm);
      const first = all.find((s) => s.sessionNumber === 1);
      const fourth = all.find((s) => s.sessionNumber === 4);
      if (!first || !fourth) throw new Error("seed sessions missing");
      const [trashed] = Array.from(await db.execute(sql`SELECT id FROM game_sessions WHERE campaign_id = ${campaignId} AND deleted_at IS NOT NULL`));
      // Another campaign's session: its id is never answered here.
      const [{ id: foreign }] = await db
        .insert(gameSessions)
        .values({ campaignId: otherCampaignId, userId: stranger, sessionNumber: 1, status: "active", data: {} })
        .returning({ id: gameSessions.id });
      try {
        const query = `?ids=${fourth.id},${first.id},${trashed.id as number},${foreign},${fourth.id}`;
        const full = await getJson(sessionsRoute, `${path}${query}`, dm);
        expect(full).toEqual({ status: 200, body: JSON.parse(JSON.stringify([first, fourth])) });
        const summaries = (await getSessionSummariesByCampaign(campaignId, dm)).filter((s) => s.id === first.id || s.id === fourth.id);
        expect(await getJson(sessionsRoute, `${path}${query}&view=summary`, dm)).toEqual({ status: 200, body: JSON.parse(JSON.stringify(summaries)) });
        expect((await getJson(sessionsRoute, `${path}${query}`, aria)).status).toBe(404);
        const tooMany = Array.from({ length: 51 }, (_, i) => i + 1).join(",");
        for (const bad of ["", "a", "1,,2", "0", "-3", tooMany]) {
          expect((await getJson(sessionsRoute, `${path}?ids=${bad}`, dm)).status).toBe(400);
        }
      } finally {
        await db.execute(sql`DELETE FROM game_sessions WHERE id = ${foreign}`);
      }
    });
  });

  describe("the player view", () => {
    it("answers every member, and the DM's preview, as before", async () => {
      for (const as of [aria, bo, cy, dm]) {
        const now = await getJson(playerViewRoute, `/api/campaigns/${campaignId}/player-view`, as);
        expect(now.status).toBe(200);
        expect(now.body).toEqual(await playerViewBefore(campaignId, as));
      }
      expect((await getJson(playerViewRoute, `/api/campaigns/${campaignId}/player-view`, stranger)).status).toBe(404);
    });

    it("still shows the stash's current content and the party", async () => {
      const { body } = await getJson(playerViewRoute, `/api/campaigns/${campaignId}/player-view`, aria);
      const view = body as {
        party: unknown[];
        myCharacter: { held: unknown };
        sessions: { sessionNumber: number; data: { items: { name: string }[]; equipment: { name: string; givenToMe: boolean }[]; npcs: unknown[]; places: unknown[]; encounters: unknown[] } }[];
      };
      expect(view.party).toEqual([
        { name: "Aria", race: "Human", class: "Warrior" },
        { name: "Bo", race: "Elf", class: null },
        { name: "Cy", race: null, class: null },
      ]);
      expect(view.myCharacter.held).toEqual({
        items: [{ name: "Held Map", description: "In the bag" }, { name: "Plain Note", description: "Own" }],
        equipment: [{ name: "Ring of Now", type: "misc", rarity: "rare" }, { name: "Frost Blade", type: "weapon", rarity: "rare" }],
      });
      expect(view.sessions.map((s) => s.sessionNumber)).toEqual([1, 2, 4]);
      const s1 = view.sessions[0].data;
      expect(s1.items.map((i) => i.name)).toEqual(["Map of Now", "Foreign copy"]);
      expect(s1.equipment).toMatchObject([{ name: "Frost Blade", givenToMe: true }]);
      expect(s1.npcs).toEqual([{ name: "Ferryman", role: "Guide", description: "Now he speaks", disposition: "friendly" }]);
      expect(s1.places).toEqual([{ name: "Harbor", description: "Salt and tar", ownDescription: "Wet" }]);
      expect(s1.encounters).toEqual([{ name: "Ambush", location: "New Mill", status: "started" }]);
    });

    it("reads no party sheet whole, and only the stash entries the player is shown", async () => {
      const statements = await statementsOf(() => getPlayerCampaignView(campaignId, aria));
      const party = statements.filter((s) => /ORDER BY ch\.name/.test(s.sql));
      expect(party).toHaveLength(1);
      expect(readsWholeData(party[0].sql)).toBe(false);
      const stash = statements.filter((s) => /from "campaign_items"/i.test(s.sql));
      expect(stash).toHaveLength(1);
      expect(stash[0].params[0]).toBe(campaignId);
      const asked = stash[0].params.slice(1).map(Number);
      const shown = ["mapShown", "bladeGiven", "ferryman", "harbor", "mill", "heldMap", "heldRing", "foreign"].map((k) => ids[k]);
      expect([...new Set(asked)].sort((a, b) => a - b)).toEqual([...shown].sort((a, b) => a - b));
      for (const hidden of ["keyHidden", "lootHidden", "cloakForBo", "npcUnused", "cave"]) expect(asked).not.toContain(ids[hidden]);
    });

    it("asks a player who is shown less for less", async () => {
      const statements = await statementsOf(() => getPlayerCampaignView(campaignId, cy));
      const asked = statements.filter((s) => /from "campaign_items"/i.test(s.sql)).flatMap((s) => s.params.slice(1));
      // Cy sees what everyone sees: not Aria's blade and held entries, nor Bo's cloak.
      expect(asked).toContain(ids.mapShown);
      for (const notShown of ["bladeGiven", "heldMap", "heldRing", "cloakForBo"]) expect(asked).not.toContain(ids[notShown]);
    });

    it("reads no stash at all when nothing shown comes from it", async () => {
      const statements = await statementsOf(() => getPlayerCampaignView(otherCampaignId, stranger));
      expect(statements.length).toBeGreaterThan(0);
      expect(statements.filter((s) => /from "campaign_items"/i.test(s.sql))).toEqual([]);
    });
  });

  describe("the player's page", () => {
    const viewPath = `/api/campaigns/${"{id}"}/player-view`;
    const path = (rest = ""): string => viewPath.replace("{id}", String(campaignId)) + rest;

    it("lists every session as the whole view made it, with the content of the newest active one only", async () => {
      for (const as of [aria, bo, cy, dm]) {
        const before = (await playerViewBefore(campaignId, as)) as BeforeView;
        const now = await getJson(playerViewRoute, path("?view=summary"), as);
        expect(now.status).toBe(200);
        expect(now.body).toEqual(summaryBefore(before));
      }
      expect((await getJson(playerViewRoute, path("?view=summary"), stranger)).status).toBe(404);
      expect((await getJson(playerViewRoute, path("?view=everything"), aria)).status).toBe(400);
    });

    it("keeps the story, what was received and the icons that the page shows", async () => {
      const { body } = await getJson(playerViewRoute, path("?view=summary"), aria);
      const view = body as Parameters<typeof receivedLoot>[0] & object;
      expect(view.sessions.map((s) => [s.sessionNumber, s.status, s.data === null])).toEqual([[1, "locked", true], [2, "locked", true], [4, "active", false]]);
      expect(view.sessions.map((s) => s.shows)).toEqual([
        { readAloud: false, places: true, npcs: true, rewards: true },
        { readAloud: true, places: false, npcs: false, rewards: true },
        { readAloud: false, places: false, npcs: false, rewards: true },
      ]);
      const { allItems, allEquipment } = receivedLoot(view);
      // The blade from session 1 by its stash name, the torch from tonight, then what Aria holds that came another way.
      expect(allEquipment.map((e) => [e.name, e.sessionNumber])).toEqual([["Frost Blade", 1], ["Ring of Now", null]]);
      expect(allItems.map((i) => [i.name, i.sessionNumber])).toEqual([["Torch", 4], ["Held Map", null], ["Plain Note", null]]);
      // The story so far comes with the session when its card is opened.
      const s1 = await getJson(playerSessionRoute, path(`/sessions/${view.sessions[0].id}`), aria, { id: String(campaignId), sessionId: String(view.sessions[0].id) });
      expect(s1.body).toMatchObject({ sessionNumber: 1, data: { sessionNotes: { summary: "They crossed", followUp: "The mill" }, hook: "The ferry" } });
    });

    it("answers a session's card with the session as the whole view has it", async () => {
      for (const as of [aria, bo, cy, dm]) {
        const before = (await playerViewBefore(campaignId, as)) as BeforeView;
        for (const session of before.sessions) {
          const params = { id: String(campaignId), sessionId: String(session.id) };
          expect(await getJson(playerSessionRoute, path(`/sessions/${session.id}`), as, params)).toEqual({ status: 200, body: session });
        }
      }
    });

    it("refuses a session the players do not see, and anyone outside the campaign", async () => {
      const rows = await db.select({ id: gameSessions.id, n: gameSessions.sessionNumber, d: gameSessions.deletedAt }).from(gameSessions).where(sql`${gameSessions.campaignId} = ${campaignId}`);
      const olderActive = rows.find((r) => r.n === 3)!.id;
      const trashed = rows.find((r) => r.n === 5)!.id;
      const [{ id: elsewhere }] = await db.insert(gameSessions).values({ campaignId: otherCampaignId, userId: stranger, sessionNumber: 1, status: "locked", data: {} }).returning({ id: gameSessions.id });
      const ask = (sessionId: number, as: string) => getJson(playerSessionRoute, path(`/sessions/${sessionId}`), as, { id: String(campaignId), sessionId: String(sessionId) });
      for (const sessionId of [olderActive, trashed, elsewhere, 2_000_000]) {
        expect(await ask(sessionId, aria)).toEqual({ status: 404, body: expect.objectContaining({ code: "sessionNotShown" }) });
      }
      const first = rows.find((r) => r.n === 1)!.id;
      expect(await ask(first, stranger)).toEqual({ status: 404, body: expect.objectContaining({ code: "notCampaignMember" }) });
      // The other campaign's own DM, with this campaign's session through their own campaign.
      const through = await getJson(playerSessionRoute, path(`/sessions/${first}`), stranger, { id: String(otherCampaignId), sessionId: String(first) });
      expect(through).toEqual({ status: 404, body: expect.objectContaining({ code: "sessionNotShown" }) });
      await db.delete(gameSessions).where(sql`${gameSessions.id} = ${elsewhere}`);
      // A campaign in the trash: no session of it for a player or its DM, as neither player view gives one.
      await db.update(campaigns).set({ deletedAt: new Date() }).where(sql`${campaigns.id} = ${campaignId}`);
      try {
        const notMember = { status: 404, body: expect.objectContaining({ code: "notCampaignMember" }) };
        for (const as of [aria, dm]) {
          expect(await ask(first, as)).toEqual(notMember);
          expect(await getJson(playerViewRoute, path(), as)).toEqual(notMember);
          expect(await getJson(playerViewRoute, path("?view=summary"), as)).toEqual(notMember);
        }
      } finally {
        await db.update(campaigns).set({ deletedAt: null }).where(sql`${campaigns.id} = ${campaignId}`);
      }
      expect((await ask(first, aria)).status).toBe(200);
    });

    it("reads no locked session's data whole, only the newest active one's", async () => {
      const statements = await statementsOf(() => getPlayerCampaignSummaryView(campaignId, aria));
      const sessions = statements.filter((s) => /from "game_sessions"/i.test(s.sql));
      expect(sessions).toHaveLength(2);
      const whole = sessions.filter((s) => readsWholeData(s.sql));
      expect(whole).toHaveLength(1);
      expect(whole[0].sql).toMatch(/"status" <> \$\d+/);
      const parts = sessions.find((s) => !readsWholeData(s.sql))!;
      expect(parts.sql).toMatch(/jsonb_build_object/);
      expect(parts.params).toEqual(expect.arrayContaining(["npcs", "places", "items", "equipment", "readAloud"]));
      // The whole view, which the MCP reads, still reads every session whole.
      const full = await statementsOf(() => getPlayerCampaignView(campaignId, aria));
      expect(full.filter((s) => /from "game_sessions"/i.test(s.sql) && readsWholeData(s.sql))).toHaveLength(1);
    });
  });
});
