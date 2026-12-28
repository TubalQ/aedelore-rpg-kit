import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// Handing a campaign over: the DM offers the campaign to a
// member, who accepts or declines, and the DM can withdraw the offer. On
// accept the campaign, its sessions (the trash included) and with them its
// stash become the member's, the member leaves the player list, and the old
// DM is out of the campaign. Run against the schema of the migration found by
// its name in the journal.

const url = process.env.TEST_DATABASE_URL;

const dir = join(process.cwd(), "drizzle");
const journal = JSON.parse(readFileSync(join(dir, "meta", "_journal.json"), "utf8")) as { entries: { tag: string }[] };
const tag = journal.entries.find((e) => e.tag.endsWith("_campaign_transfers"))?.tag;
if (!tag) throw new Error("no migration _campaign_transfers in the journal");

const KB = 1024;

describe.skipIf(!url)("handing a campaign over (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { and, eq, sql } = await import("drizzle-orm");
  const { users, campaigns, campaignPlayers, campaignTransfers, campaignItems, characters, gameSessions } = await import("@/lib/db/schema");
  const { setSettings, DEFAULT_LIMITS } = await import("@/lib/db/queries/app-settings");
  const { CodedHttpError } = await import("@/lib/api/http-error");
  const { accountDataBytes } = await import("@/lib/api/data-budget");
  const transfer = await import("./campaign-transfer");
  const { getCampaignPlayers, getCampaignsByUser, leaveCampaign } = await import("./campaigns");
  const { anonymizeUser } = await import("./users");
  const { createSession } = await import("./sessions");

  let release: () => Promise<void> = async () => {};
  let dm: string;
  let heir: string;
  let other: string;
  let stranger: string;
  let campaignId: number;
  let dmOwn: number;
  let heirsHero: number;
  let othersHero: number;

  const truncate = () => db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions, app_settings RESTART IDENTITY CASCADE`);

  /** The code of what `run` threw, or "ok". */
  const codeOf = async (run: () => Promise<unknown>): Promise<string> => {
    try {
      await run();
      return "ok";
    } catch (err) {
      if (err instanceof CodedHttpError) return err.code;
      throw err;
    }
  };

  const offers = async () => db.select().from(campaignTransfers);
  const owner = async () => (await db.select({ userId: campaigns.userId }).from(campaigns).where(eq(campaigns.id, campaignId)))[0]?.userId;
  const members = async () => (await db.select({ userId: campaignPlayers.userId }).from(campaignPlayers).where(eq(campaignPlayers.campaignId, campaignId))).map((m) => m.userId).sort();

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
  }, 600_000);

  beforeEach(async () => {
    await truncate();
    [{ id: dm }, { id: heir }, { id: other }, { id: stranger }] = await db
      .insert(users)
      .values([{ name: "DM" }, { name: "Heir" }, { name: "Other" }, { name: "Stranger" }])
      .returning({ id: users.id });
    [{ id: campaignId }] = await db.insert(campaigns).values({ userId: dm, name: "Saga", shareCode: "SAGA0001" }).returning({ id: campaigns.id });
    await db.insert(campaignPlayers).values([{ campaignId, userId: heir }, { campaignId, userId: other }]);
    [{ id: dmOwn }, { id: heirsHero }, { id: othersHero }] = await db
      .insert(characters)
      .values([
        { userId: dm, campaignId, name: "Guide", data: {}, attributesLocked: true, locksDmHeld: true },
        { userId: heir, campaignId, name: "Hero", data: {}, attributesLocked: true, locksDmHeld: true },
        { userId: other, campaignId, name: "Rogue", data: {} },
      ])
      .returning({ id: characters.id });
    await db.insert(gameSessions).values([
      { campaignId, userId: dm, sessionNumber: 1, data: { hook: "Mist" } },
      { campaignId, userId: dm, sessionNumber: 2, data: {}, deletedAt: new Date() },
    ]);
    await db.insert(campaignItems).values({ campaignId, kind: "quest", data: { name: "Key", description: "" } });
  });

  afterAll(async () => {
    await truncate();
    await release();
  });

  it("offers the campaign to a member, once, and only the DM can", async () => {
    expect(await codeOf(() => transfer.offerCampaignTransfer(campaignId, heir, other))).toBe("campaignNotFound");
    expect(await codeOf(() => transfer.offerCampaignTransfer(campaignId, stranger, heir))).toBe("campaignNotFound");
    expect(await codeOf(() => transfer.offerCampaignTransfer(campaignId, dm, stranger))).toBe("campaignOrPlayerNotFound");
    expect(await codeOf(() => transfer.offerCampaignTransfer(campaignId, dm, dm))).toBe("campaignOrPlayerNotFound");
    expect(await offers()).toEqual([]);

    const offer = await transfer.offerCampaignTransfer(campaignId, dm, heir);
    expect(offer).toMatchObject({ campaignId, userId: heir });
    // One open offer per campaign, also when two are sent at once.
    expect(await codeOf(() => transfer.offerCampaignTransfer(campaignId, dm, other))).toBe("transferPending");
    expect((await offers()).map((o) => o.userId)).toEqual([heir]);
  });

  it("sends two offers at once: one is made and the other is refused", async () => {
    const results = await Promise.all([
      codeOf(() => transfer.offerCampaignTransfer(campaignId, dm, heir)),
      codeOf(() => transfer.offerCampaignTransfer(campaignId, dm, other)),
    ]);
    expect(results.sort()).toEqual(["ok", "transferPending"]);
    expect(await offers()).toHaveLength(1);
  });

  it("shows the offer to the DM and to the member it is for, and to no other player", async () => {
    await transfer.offerCampaignTransfer(campaignId, dm, heir);
    const of = async (userId: string) => (await getCampaignsByUser(userId)).find((c) => c.id === campaignId)?.transferOffer;
    // The member has no display name: they are named by their character in
    // the campaign, as the player list names them.
    expect(await of(dm)).toEqual({ userId: heir, name: "Hero" });
    expect(await of(heir)).toEqual({ userId: heir, name: "Hero" });
    expect(await of(other)).toBeNull();
  });

  it("names the member by their display name or character, never by the name from the sign-in", async () => {
    await db.update(users).set({ name: "Anna Svensson" }).where(eq(users.id, heir));
    await transfer.offerCampaignTransfer(campaignId, dm, heir);
    const name = async () => (await getCampaignsByUser(dm)).find((c) => c.id === campaignId)?.transferOffer?.name;
    expect(await name()).toBe("Hero");
    // Without a character in the campaign the page shows "unknown".
    await db.update(characters).set({ campaignId: null }).where(eq(characters.id, heirsHero));
    expect(await name()).toBeNull();
    await db.update(users).set({ displayName: "Anna" }).where(eq(users.id, heir));
    expect(await name()).toBe("Anna");
  });

  it("lets the member decline and the DM withdraw, and nobody else close it", async () => {
    await transfer.offerCampaignTransfer(campaignId, dm, heir);
    expect(await codeOf(() => transfer.closeCampaignTransfer(campaignId, other))).toBe("transferNotFound");
    expect(await codeOf(() => transfer.closeCampaignTransfer(campaignId, stranger))).toBe("transferNotFound");
    expect(await transfer.closeCampaignTransfer(campaignId, heir)).toBe("declined");
    expect(await offers()).toEqual([]);
    expect(await codeOf(() => transfer.closeCampaignTransfer(campaignId, heir))).toBe("transferNotFound");

    await transfer.offerCampaignTransfer(campaignId, dm, heir);
    expect(await transfer.closeCampaignTransfer(campaignId, dm)).toBe("withdrawn");
    expect(await offers()).toEqual([]);
    expect(await owner()).toBe(dm);
  });

  it("drops the offer when the member leaves or deletes their account", async () => {
    await transfer.offerCampaignTransfer(campaignId, dm, heir);
    await leaveCampaign(campaignId, heir);
    expect(await offers()).toEqual([]);

    await transfer.offerCampaignTransfer(campaignId, dm, other);
    await anonymizeUser(other);
    expect(await offers()).toEqual([]);
  });

  it("cannot hand the campaign to a member who deleted their account, though their character stays", async () => {
    // The member plays Rogue in the campaign, so the membership stays (anonymizeAccount).
    await anonymizeUser(other);
    const players = await getCampaignPlayers(campaignId, dm);
    expect(players?.find((p) => p.id === other)).toMatchObject({ accountDeleted: true, username: "Rogue" });
    expect(players?.find((p) => p.id === heir)?.accountDeleted).toBe(false);
    await expect(transfer.offerCampaignTransfer(campaignId, dm, other)).rejects.toMatchObject({ status: 404, code: "campaignOrPlayerNotFound" });
  });

  it("hands the campaign, its sessions and its stash over on accept, and the old DM is out of it", async () => {
    const dmBytes = await accountDataBytes(db, dm);
    const heirBytes = await accountDataBytes(db, heir);
    await transfer.offerCampaignTransfer(campaignId, dm, heir);
    expect(await transfer.acceptCampaignTransfer(campaignId, heir)).toEqual({ campaignId, previousOwner: dm });

    expect(await owner()).toBe(heir);
    const sessions = await db.select({ userId: gameSessions.userId }).from(gameSessions).where(eq(gameSessions.campaignId, campaignId));
    expect(sessions.map((s) => s.userId)).toEqual([heir, heir]);
    // The stash follows the campaign: it now counts against the new DM.
    expect(await accountDataBytes(db, heir)).toBeGreaterThan(heirBytes);
    expect(await accountDataBytes(db, dm)).toBeLessThan(dmBytes);
    expect(await members()).toEqual([other]);
    expect(await offers()).toEqual([]);

    const chars = await db.select({ id: characters.id, campaignId: characters.campaignId, locksDmHeld: characters.locksDmHeld }).from(characters);
    const byId = new Map(chars.map((c) => [c.id, c]));
    // The old DM's own character left with them, its locks theirs again.
    expect(byId.get(dmOwn)).toMatchObject({ campaignId: null, locksDmHeld: false });
    // The new DM's character stays, now the DM's own; the party stays.
    expect(byId.get(heirsHero)).toMatchObject({ campaignId, locksDmHeld: true });
    expect(byId.get(othersHero)).toMatchObject({ campaignId });

    const list = await getCampaignsByUser(heir);
    expect(list.find((c) => c.id === campaignId)).toMatchObject({ role: "dm", shareCode: "SAGA0001", transferOffer: null });
    expect((await getCampaignsByUser(dm)).find((c) => c.id === campaignId)).toBeUndefined();
  });

  it("lets only the member the offer is for accept it", async () => {
    await transfer.offerCampaignTransfer(campaignId, dm, heir);
    for (const who of [stranger, other, dm]) {
      expect(await codeOf(() => transfer.acceptCampaignTransfer(campaignId, who))).toBe("transferNotFound");
    }
    expect(await owner()).toBe(dm);
    expect(await members()).toEqual([heir, other].sort());
    expect(await offers()).toHaveLength(1);
  });

  it("does not accept an offer for a campaign in the trash", async () => {
    await transfer.offerCampaignTransfer(campaignId, dm, heir);
    await db.update(campaigns).set({ deletedAt: new Date() }).where(eq(campaigns.id, campaignId));
    expect(await codeOf(() => transfer.acceptCampaignTransfer(campaignId, heir))).toBe("transferNotFound");
    expect(await owner()).toBe(dm);
  });

  it("takes the campaign over once when two accepts come at once", async () => {
    await transfer.offerCampaignTransfer(campaignId, dm, heir);
    const results = await Promise.all([
      codeOf(() => transfer.acceptCampaignTransfer(campaignId, heir)),
      codeOf(() => transfer.acceptCampaignTransfer(campaignId, heir)),
    ]);
    expect(results.sort()).toEqual(["ok", "transferNotFound"]);
    expect(await owner()).toBe(heir);
    expect(await members()).toEqual([other]);
  });

  it("lets a create that waits for an accept find the campaign gone, and creates nothing", async () => {
    await transfer.offerCampaignTransfer(campaignId, dm, heir);
    let created: Promise<unknown> = Promise.resolve();
    await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT id FROM campaigns WHERE id = ${campaignId} FOR UPDATE`);
      created = createSession(dm, campaignId, { title: "Late" }, { started: true });
      // Give the create time to reach the lock and wait there.
      await new Promise((r) => setTimeout(r, 200));
      await tx.update(campaigns).set({ userId: heir }).where(eq(campaigns.id, campaignId));
    });
    expect(await created).toBeNull();
    const titles = await db.select({ title: gameSessions.title }).from(gameSessions).where(eq(gameSessions.campaignId, campaignId));
    expect(titles.map((t) => t.title)).not.toContain("Late");
  });

  it("waits for a session save that holds the session, without a deadlock", async () => {
    await transfer.offerCampaignTransfer(campaignId, dm, heir);
    const [{ id: sessionId }] = await db.select({ id: gameSessions.id }).from(gameSessions).where(and(eq(gameSessions.campaignId, campaignId), sql`deleted_at IS NULL`));
    let accepted: Promise<string> = Promise.resolve("");
    // As updateSession: the session row locked, then the campaign row written.
    await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT id FROM game_sessions WHERE id = ${sessionId} FOR UPDATE`);
      accepted = codeOf(() => transfer.acceptCampaignTransfer(campaignId, heir));
      await new Promise((r) => setTimeout(r, 200));
      await tx.update(campaigns).set({ updatedAt: new Date() }).where(eq(campaigns.id, campaignId));
    });
    expect(await accepted).toBe("ok");
    expect(await owner()).toBe(heir);
  });

  it("drops an open offer when the DM deletes their account first, and the campaign stays in the trash", async () => {
    await transfer.offerCampaignTransfer(campaignId, dm, heir);
    await anonymizeUser(dm);
    expect(await offers()).toEqual([]);
    expect(await codeOf(() => transfer.acceptCampaignTransfer(campaignId, heir))).toBe("transferNotFound");
    const [row] = await db.select({ userId: campaigns.userId, deletedAt: campaigns.deletedAt }).from(campaigns).where(eq(campaigns.id, campaignId));
    expect(row.userId).toBe(dm);
    expect(row.deletedAt).not.toBeNull();
    expect((await getCampaignsByUser(heir)).find((c) => c.id === campaignId)).toBeUndefined();
  });

  it("refuses an accept that would put the new DM over the data budget, and changes nothing", async () => {
    await setSettings({ limits: { ...DEFAULT_LIMITS, accountMb: 1 } });
    await db.insert(characters).values({ userId: heir, name: "Filler", data: { background: "x".repeat(900 * KB) }, deletedAt: new Date() });
    await db.update(gameSessions).set({ data: { hook: "y".repeat(200 * KB) } }).where(and(eq(gameSessions.campaignId, campaignId), eq(gameSessions.sessionNumber, 1)));
    await transfer.offerCampaignTransfer(campaignId, dm, heir);

    let thrown: unknown;
    try {
      await transfer.acceptCampaignTransfer(campaignId, heir);
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(CodedHttpError);
    expect(thrown).toMatchObject({ status: 409, code: "transferOverBudget", params: { max: 1 } });
    expect(await owner()).toBe(dm);
    expect(await members()).toEqual([heir, other].sort());
    expect(await offers()).toHaveLength(1);
    const [guide] = await db.select({ campaignId: characters.campaignId }).from(characters).where(eq(characters.id, dmOwn));
    expect(guide.campaignId).toBe(campaignId);
  });

  it("refuses an accept when the new DM already has the most campaigns allowed", async () => {
    await setSettings({ limits: { ...DEFAULT_LIMITS, campaignsPerUser: 1 } });
    await db.insert(campaigns).values({ userId: heir, name: "Own", deletedAt: new Date() });
    await transfer.offerCampaignTransfer(campaignId, dm, heir);
    expect(await codeOf(() => transfer.acceptCampaignTransfer(campaignId, heir))).toBe("tooManyCampaigns");
    expect(await owner()).toBe(dm);
  });

  it("is the migration's table, with the live updates' trigger", async () => {
    expect(tag).toMatch(/_campaign_transfers$/);
    const [row] = Array.from(await db.execute(sql`SELECT count(*)::int AS n FROM pg_trigger WHERE tgname = 'aedelore_notify' AND tgrelid = 'campaign_transfers'::regclass`)) as { n: number }[];
    expect(row.n).toBe(1);
  });
});
