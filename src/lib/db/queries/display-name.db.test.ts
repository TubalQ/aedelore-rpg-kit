import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// The others in a campaign, and any AI
// client a member connects, see the account's display name, else the name of
// its character there, else nothing (the page says "Player"). The name from
// the sign-in (Keycloak's first and last name, users.name) reaches no one
// else. A display name is unique whatever the case, 2 to 24 characters and
// without "@", in the database too.

const who = vi.hoisted(() => ({ user: null as { id: string; isAdmin: boolean } | null }));
vi.mock("@/lib/auth/api-auth", () => ({
  sessionAuth: async () => (who.user ? { user: who.user } : null),
  apiAuth: async () => (who.user ? { user: who.user } : null),
}));

const url = process.env.TEST_DATABASE_URL;

/** The Keycloak names, which must never reach another member. */
const KEYCLOAK = { dm: "Dagny Kc-Efternamn", player: "Pelle Kc-Efternamn", newcomer: "Nora Kc-Efternamn" };

describe.skipIf(!url)("display names (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql, eq } = await import("drizzle-orm");
  const { users, campaigns, campaignPlayers, campaignBans, characters } = await import("@/lib/db/schema");
  const { getCampaignCharacters, getCampaignPlayers, getExcludedPlayers, getPlayerCampaignView } = await import("./campaigns");
  const { getDisplayName, setDisplayName } = await import("./users");
  const displayNameRoute = await import("@/app/api/account/display-name/route");
  const playersRoute = await import("@/app/api/campaigns/[id]/players/route");
  let release: () => Promise<void> = async () => {};
  let dm: string;
  let player: string;
  let newcomer: string;
  let campaignId: number;

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
  }, 600_000);
  beforeEach(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, game_sessions RESTART IDENTITY CASCADE`);
    [{ id: dm }, { id: player }, { id: newcomer }] = await db
      .insert(users)
      .values([{ name: KEYCLOAK.dm }, { name: KEYCLOAK.player }, { name: KEYCLOAK.newcomer }])
      .returning({ id: users.id });
    [{ id: campaignId }] = await db.insert(campaigns).values({ userId: dm, name: "C" }).returning({ id: campaigns.id });
    await db.insert(campaignPlayers).values([{ campaignId, userId: player }, { campaignId, userId: newcomer }]);
    await db.insert(characters).values({ userId: player, campaignId, name: "Aria", data: {} });
    who.user = null;
  });
  afterAll(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, game_sessions RESTART IDENTITY CASCADE`);
    await release();
  });

  const req = (path: string, method = "GET", body?: unknown) =>
    new NextRequest(`http://test${path}`, {
      method,
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const saveAs = async (id: string, displayName: unknown) => {
    who.user = { id, isAdmin: false };
    const res = await displayNameRoute.PUT(req("/api/account/display-name", "PUT", { displayName }), undefined);
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };

  describe("saving one", () => {
    it("saves it trimmed and reads it back", async () => {
      expect(await saveAs(player, "  Pelle  ")).toEqual({ status: 200, body: { displayName: "Pelle" } });
      who.user = { id: player, isAdmin: false };
      const res = await displayNameRoute.GET(req("/api/account/display-name"), undefined);
      expect(await res.json()).toEqual({ displayName: "Pelle" });
      expect(await getDisplayName(newcomer)).toBeNull();
    });

    it("refuses a name another account has, whatever the case, with a code", async () => {
      await saveAs(player, "Pelle");
      expect(await saveAs(newcomer, "pELLE")).toEqual({
        status: 409,
        body: expect.objectContaining({ code: "displayNameTaken", params: { name: "pELLE" } }),
      });
      expect(await getDisplayName(newcomer)).toBeNull();
      // The account's own name in another case is no clash.
      expect(await saveAs(player, "PELLE")).toEqual({ status: 200, body: { displayName: "PELLE" } });
    });

    it("refuses a name that is too short, too long or has an @, with a code", async () => {
      for (const bad of ["a", "   b  ", "x".repeat(25), "pelle@example.invalid", 7]) {
        expect(await saveAs(player, bad)).toEqual({ status: 400, body: expect.objectContaining({ code: "displayNameInvalid", params: { min: 2, max: 24 } }) });
      }
      expect(await getDisplayName(player)).toBeNull();
    });

    it("is held by the database too: shape and lower-case uniqueness", async () => {
      await expect(db.update(users).set({ displayName: "a" }).where(eq(users.id, player))).rejects.toThrow();
      await expect(db.update(users).set({ displayName: "a@b.c" }).where(eq(users.id, player))).rejects.toThrow();
      await db.update(users).set({ displayName: "Mira" }).where(eq(users.id, player));
      await expect(db.update(users).set({ displayName: "mira" }).where(eq(users.id, newcomer))).rejects.toThrow();
      expect(await setDisplayName(newcomer, "MIRA")).toEqual({ code: "displayNameTaken" });
    });
  });

  describe("what the others see", () => {
    it("the players list: display name, else the character, else nothing; never the Keycloak name", async () => {
      await saveAs(dm, "Dagny");
      who.user = { id: newcomer, isAdmin: false };
      const res = await playersRoute.GET(req(`/api/campaigns/${campaignId}/players`), { params: Promise.resolve({ id: String(campaignId) }) });
      const text = await res.text();
      const list = JSON.parse(text) as { id: string; username: string | null }[];
      expect(list.map((p) => [p.id, p.username])).toEqual([
        [player, "Aria"],
        [newcomer, null],
      ]);
      for (const name of Object.values(KEYCLOAK)) expect(text).not.toContain(name);

      await saveAs(player, "Pelle");
      expect((await getCampaignPlayers(campaignId, dm))?.find((p) => p.id === player)?.username).toBe("Pelle");
    });

    it("the DM's party: the player's display name, else the character", async () => {
      await db.insert(characters).values({ userId: dm, campaignId, name: "Guide", data: {} });
      const party = await getCampaignCharacters(campaignId, dm);
      expect(party?.map((c) => [c.name, c.playerName])).toEqual([
        ["Aria", "Aria"],
        ["Guide", "Guide"],
      ]);
      await saveAs(player, "Pelle");
      expect((await getCampaignCharacters(campaignId, dm))?.find((c) => c.name === "Aria")?.playerName).toBe("Pelle");
      expect(JSON.stringify(party)).not.toContain("Kc-Efternamn");
    });

    it("the DM in the player view: display name, else the DM's own character in the campaign, else nothing", async () => {
      const dmName = async () => (await getPlayerCampaignView(campaignId, player))?.campaign.dmName;
      expect(await dmName()).toBeNull();
      await db.insert(characters).values({ userId: dm, campaignId, name: "Guide", data: {} });
      expect(await dmName()).toBe("Guide");
      await saveAs(dm, "Dagny");
      expect(await dmName()).toBe("Dagny");
      expect(JSON.stringify(await getPlayerCampaignView(campaignId, player))).not.toContain("Kc-Efternamn");
    });

    it("the DM's list of excluded players: display name, else nothing", async () => {
      await db.insert(campaignBans).values([{ campaignId, userId: newcomer }]);
      expect((await getExcludedPlayers(campaignId, dm))?.map((p) => p.username)).toEqual([null]);
      await saveAs(newcomer, "Nora");
      expect((await getExcludedPlayers(campaignId, dm))?.map((p) => p.username)).toEqual(["Nora"]);
    });
  });

  describe("the migration", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const dir = join(process.cwd(), "drizzle");
    const journal = JSON.parse(readFileSync(join(dir, "meta", "_journal.json"), "utf8")) as { entries: { tag: string }[] };
    const tag = journal.entries.find((e) => e.tag.endsWith("_display_name"))?.tag;

    it("is in the journal and leaves the v1 names (users.username) as they are", async () => {
      expect(tag).toBeDefined();
      const migration = readFileSync(join(dir, `${tag}.sql`), "utf8");
      expect(migration).not.toMatch(/\b(UPDATE|DELETE|DROP|RENAME)\b/i);
    });
  });
});
