import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// A session is planned, started or locked. Players see
// the started and locked sessions in every player read (the whole view the
// MCP reads, the player's page, one session, the count in the campaign list)
// and never a planned one; hook and prolog come with a started session. A
// session the web creates is planned, one the MCP creates is started. The
// migration keeps what the players saw before: the locked sessions and the
// unlocked one with the highest number. Same setup as the other *.db.test.ts
// files: an empty throwaway database with the schema.

// The caller: signed in in the browser, or (viaToken) known only from a bearer token.
const who = vi.hoisted(() => ({ user: null as { id: string; isAdmin: boolean } | null, viaToken: false }));
vi.mock("@/lib/auth/api-auth", () => ({
  sessionAuth: async () => (who.user && !who.viaToken ? { user: who.user } : null),
  apiAuth: async () => (who.user ? { user: who.user } : null),
}));

const url = process.env.TEST_DATABASE_URL;

const dir = join(process.cwd(), "drizzle");
const journal = JSON.parse(readFileSync(join(dir, "meta", "_journal.json"), "utf8")) as { entries: { tag: string }[] };
const tag = journal.entries.find((e) => e.tag.endsWith("_session_started"))?.tag;
if (!tag) throw new Error("no migration _session_started in the journal");
const migration = readFileSync(join(dir, `${tag}.sql`), "utf8");

const STORY = { hook: "The bell rings", prolog: "Fog over the harbor" };

describe.skipIf(!url)("session states (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql, eq } = await import("drizzle-orm");
  const { users, campaigns, campaignPlayers, characters, gameSessions } = await import("@/lib/db/schema");
  const { getCampaignsByUser, getPlayerCampaignSummaryView, getPlayerCampaignView, getPlayerSessionView } = await import("./campaigns");
  const { lockSession, startSession, unlockSession } = await import("./sessions");
  const { filterSessionForPlayer } = await import("@/lib/session/player-view");
  const sessionsRoute = await import("@/app/api/campaigns/[id]/sessions/route");
  const startRoute = await import("@/app/api/sessions/[id]/start/route");
  let release: () => Promise<void> = async () => {};
  let dm: string;
  let player: string;
  let campaignId: number;

  const addSession = async (n: number, values: { status?: "active" | "locked"; started?: boolean; deletedAt?: Date; campaign?: number } = {}): Promise<number> => {
    const [{ id }] = await db
      .insert(gameSessions)
      .values({ campaignId: values.campaign ?? campaignId, userId: dm, sessionNumber: n, title: `S${n}`, status: values.status ?? "active", started: values.started ?? true, deletedAt: values.deletedAt ?? null, data: STORY })
      .returning({ id: gameSessions.id });
    return id;
  };
  const playerSees = async (): Promise<number[]> => ((await getPlayerCampaignView(campaignId, player))?.sessions ?? []).map((s) => s.id);
  const playerCount = async (): Promise<number> => (await getCampaignsByUser(player)).find((c) => c.id === campaignId)?.sessionCount ?? -1;

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
  }, 600_000);
  beforeEach(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions RESTART IDENTITY CASCADE`);
    [{ id: dm }, { id: player }] = await db.insert(users).values([{ name: "DM" }, { name: "P" }]).returning({ id: users.id });
    [{ id: campaignId }] = await db.insert(campaigns).values({ userId: dm, name: "C" }).returning({ id: campaigns.id });
    await db.insert(campaignPlayers).values({ campaignId, userId: player });
    await db.insert(characters).values({ userId: player, campaignId, name: "Aria", data: {} });
  });
  afterAll(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions RESTART IDENTITY CASCADE`);
    await release();
  });

  describe("what players see in each state", () => {
    let planned: number;
    let started: number;
    let locked: number;
    beforeEach(async () => {
      locked = await addSession(1, { status: "locked" });
      started = await addSession(2);
      planned = await addSession(3, { started: false });
    });

    it("gives the started and locked sessions in the whole view, and never the planned one, even with the highest number", async () => {
      expect(await playerSees()).toEqual([locked, started]);
      const view = await getPlayerCampaignView(campaignId, player);
      expect(view?.sessions.map((s) => s.state)).toEqual(["locked", "started"]);
    });

    it("counts only those in the player's campaign list", async () => {
      expect(await playerCount()).toBe(2);
    });

    it("gives the same in the player's page, with the started session whole and its hook and prolog", async () => {
      const view = await getPlayerCampaignSummaryView(campaignId, player);
      expect(view?.sessions.map((s) => [s.id, s.state])).toEqual([
        [locked, "locked"],
        [started, "started"],
      ]);
      expect(view?.sessions[1].data).toMatchObject(STORY);
    });

    it("answers one session for a started or locked one and not for the planned one", async () => {
      expect((await getPlayerSessionView(campaignId, planned, player))?.session).toBeNull();
      expect((await getPlayerSessionView(campaignId, started, player))?.session?.data).toMatchObject(STORY);
      expect((await getPlayerSessionView(campaignId, locked, player))?.session?.data).toMatchObject(STORY);
    });

    it("shows nothing of a planned session when it reaches the filter anyway", () => {
      expect(filterSessionForPlayer(STORY, null, "planned")).toEqual({});
      expect(filterSessionForPlayer(STORY, null, "started")).toMatchObject(STORY);
    });

    it("shows a planned session once the DM starts it, and starting it again changes nothing", async () => {
      expect(await startSession(planned, dm)).toBe(true);
      expect(await playerSees()).toEqual([locked, started, planned]);
      const [{ updatedAt }] = await db.select({ updatedAt: gameSessions.updatedAt }).from(gameSessions).where(eq(gameSessions.id, planned));
      expect(await startSession(planned, dm)).toBe(true);
      const [after] = await db.select({ updatedAt: gameSessions.updatedAt }).from(gameSessions).where(eq(gameSessions.id, planned));
      expect(after.updatedAt).toEqual(updatedAt);
    });

    it("starts only the DM's own session", async () => {
      expect(await startSession(planned, player)).toBe(false);
      expect(await playerSees()).toEqual([locked, started]);
    });

    it("shows a planned session that is locked, and it is started when it is unlocked", async () => {
      expect(await lockSession(planned, dm)).toBe(true);
      expect(await playerSees()).toEqual([locked, started, planned]);
      expect(await unlockSession(planned, dm)).toBe(true);
      const view = await getPlayerCampaignView(campaignId, player);
      expect(view?.sessions.find((s) => s.id === planned)?.state).toBe("started");
    });

    it("keeps an older started session for the players when the DM plans the next one", async () => {
      await addSession(4, { started: false });
      expect(await playerSees()).toEqual([locked, started]);
    });
  });

  describe("creating a session", () => {
    const create = async (viaToken: boolean): Promise<{ status: number; id: number }> => {
      who.user = { id: dm, isAdmin: false };
      who.viaToken = viaToken;
      const res = await sessionsRoute.POST(
        new NextRequest(`http://test/api/campaigns/${campaignId}/sessions`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: "New" }) }),
        { params: Promise.resolve({ id: String(campaignId) }) },
      );
      const body = (await res.json()) as { id: number };
      return { status: res.status, id: body.id };
    };
    const startedOf = async (id: number): Promise<boolean> =>
      (await db.select({ started: gameSessions.started }).from(gameSessions).where(eq(gameSessions.id, id)))[0].started;

    it("makes a session from the web planned, and one from the MCP started as before", async () => {
      const web = await create(false);
      expect(web.status).toBe(201);
      expect(await startedOf(web.id)).toBe(false);
      const mcp = await create(true);
      expect(mcp.status).toBe(201);
      expect(await startedOf(mcp.id)).toBe(true);
      expect(await playerSees()).toEqual([mcp.id]);
    });

    it("starts it through POST /api/sessions/:id/start for its DM, and answers 404 sessionNotFound for anyone else", async () => {
      const { id } = await create(false);
      const start = async (as: string) => {
        who.user = { id: as, isAdmin: false };
        who.viaToken = false;
        const res = await startRoute.POST(new NextRequest(`http://test/api/sessions/${id}/start`, { method: "POST" }), { params: Promise.resolve({ id: String(id) }) });
        return { status: res.status, body: (await res.json()) as Record<string, unknown> };
      };
      expect(await start(player)).toMatchObject({ status: 404, body: { code: "sessionNotFound" } });
      expect(await startedOf(id)).toBe(false);
      expect(await start(dm)).toEqual({ status: 200, body: { success: true } });
      expect(await startedOf(id)).toBe(true);
    });
  });

  describe("the migration", () => {
    /** The sessions players saw before the column: the locked ones and the newest unlocked live one. */
    const sawBefore = async (cid: number): Promise<number[]> =>
      Array.from(
        await db.execute(sql`
          SELECT gs.id FROM game_sessions gs
          WHERE gs.campaign_id = ${cid} AND gs.deleted_at IS NULL
            AND (gs.status = 'locked' OR gs.id = (SELECT g2.id FROM game_sessions g2 WHERE g2.campaign_id = ${cid} AND g2.deleted_at IS NULL AND g2.status = 'active' ORDER BY g2.session_number DESC LIMIT 1))
          ORDER BY gs.session_number`),
      ).map((r) => Number(r.id));
    const runMigration = async (): Promise<void> => {
      // The database as the previous code left it: no column yet.
      await db.execute(sql`ALTER TABLE game_sessions DROP COLUMN started`);
      for (const stmt of migration.split("--> statement-breakpoint")) {
        if (stmt.trim()) await db.execute(sql.raw(stmt));
      }
    };
    const startedById = async (): Promise<Record<number, boolean>> =>
      Object.fromEntries((await db.select({ id: gameSessions.id, started: gameSessions.started }).from(gameSessions)).map((r) => [r.id, r.started]));

    it("keeps what the players see: locked and the newest unlocked live session started, the other unlocked ones planned", async () => {
      const [{ id: other }] = await db.insert(campaigns).values({ userId: dm, name: "Locked only" }).returning({ id: campaigns.id });
      const [{ id: single }] = await db.insert(campaigns).values({ userId: dm, name: "One open" }).returning({ id: campaigns.id });
      const s1 = await addSession(1, { status: "locked" });
      const s2 = await addSession(2);
      const s3 = await addSession(3);
      const s4 = await addSession(4, { status: "locked" });
      const trashed = await addSession(9, { deletedAt: new Date() });
      const o1 = await addSession(1, { status: "locked", campaign: other });
      const one = await addSession(1, { campaign: single });
      const before = await sawBefore(campaignId);
      expect(before).toEqual([s1, s3, s4]);

      await runMigration();

      expect(await startedById()).toEqual({ [s1]: true, [s2]: false, [s3]: true, [s4]: true, [trashed]: false, [o1]: true, [one]: true });
      expect(await playerSees()).toEqual(before);
    });

    it("changes nothing in a database without sessions", async () => {
      await runMigration();
      expect(await startedById()).toEqual({});
    });
  });
});
