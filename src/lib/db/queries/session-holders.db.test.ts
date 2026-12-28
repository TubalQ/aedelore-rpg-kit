import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// Who holds a session item or equipment card is read from the
// characters, who hold the stash entries. The card kept its own copy
// (givenTo) that only play mode wrote, so a give or take-back from Manage or
// the stash page was missing or stale on the card. The copy is still stored
// for older code; reads take the characters' word.
//
// Same setup as give-items.db.test.ts: an empty throwaway database with the
// app's schema, skipped unless TEST_DATABASE_URL is set.

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("session card holders read from the characters (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql, eq } = await import("drizzle-orm");
  const { users, campaigns, campaignPlayers, characters, gameSessions } = await import("@/lib/db/schema");
  const { filterSessionForPlayer } = await import("@/lib/session/player-view");
  const sessions = await import("./sessions");
  const chars = await import("./characters");
  const { getPlayerCampaignSummaryView, getPlayerCampaignView } = await import("./campaigns");
  const { listStash, placeStashEntry } = await import("./stash");
  const { receivedLoot } = await import("@/lib/campaign/received");

  type Rec = Record<string, unknown>;
  type Card = { name: string; stashId: number | null; givenTo: string[]; givenToRefs: { id: number; name: string }[] };
  let release: () => Promise<void> = async () => {};
  let dm: string;
  let p1: string;
  let p2: string;
  let campaignId: number;
  let sessionId: number;
  let aria: number;
  let bo: number;
  let map: number;
  let blade: number;

  const stored = async (): Promise<{ items: Card[]; equipment: Card[] }> =>
    (await db.select({ data: gameSessions.data }).from(gameSessions).where(eq(gameSessions.id, sessionId)))[0].data as { items: Card[]; equipment: Card[] };
  const read = async () => (await sessions.getSessionById(sessionId, dm))!.data;
  const holders = (card: Card) => ({ givenTo: card.givenTo, givenToRefs: card.givenToRefs });

  /** What a player is shown as received, the way the player-view route filters it. */
  async function received(userId: string): Promise<string[]> {
    const view = (await getPlayerCampaignView(campaignId, userId))!;
    const viewer = { id: view.myCharacter!.id, name: view.myCharacter!.name };
    return view.sessions.flatMap((s) => {
      const d = filterSessionForPlayer(s.data, viewer, "started") as { items: { name: string; givenToMe: boolean }[]; equipment: { name: string; givenToMe: boolean }[] };
      return [...d.items, ...d.equipment].filter((e) => e.givenToMe).map((e) => e.name);
    });
  }

  /** What the player's summary lists as received, by session (null: came another way), from the view the page reads. */
  async function loot(userId: string): Promise<{ items: [string, number | null][]; equipment: [string, number | null][]; seen: [string, number][] }> {
    const { allItems, allEquipment } = receivedLoot((await getPlayerCampaignSummaryView(campaignId, userId))!);
    const view = (await getPlayerCampaignView(campaignId, userId))!;
    const viewer = { id: view.myCharacter!.id, name: view.myCharacter!.name };
    const seen = view.sessions.flatMap((s) => {
      const d = filterSessionForPlayer(s.data, viewer, "started") as { items: { name: string }[]; equipment: { name: string }[] };
      return [...d.items, ...d.equipment].map((e): [string, number] => [e.name, s.sessionNumber]);
    });
    return { items: allItems.map((it) => [it.name, it.sessionNumber]), equipment: allEquipment.map((eq) => [eq.name, eq.sessionNumber]), seen };
  }

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
    const [{ n }] = Array.from(await db.execute(sql`SELECT count(*)::int AS n FROM characters`)) as { n: number }[];
    if (n > 0) throw new Error("TEST_DATABASE_URL must point at an empty throwaway database");
  }, 600_000);

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions RESTART IDENTITY CASCADE`);
    [{ id: dm }, { id: p1 }, { id: p2 }] = await db.insert(users).values([{ name: "DM" }, { name: "P1" }, { name: "P2" }]).returning({ id: users.id });
    [{ id: campaignId }] = await db.insert(campaigns).values({ userId: dm, name: "C" }).returning({ id: campaigns.id });
    await db.insert(campaignPlayers).values([p1, p2].map((userId) => ({ campaignId, userId })));
    [{ id: aria }, { id: bo }] = await db
      .insert(characters)
      .values([
        { userId: p1, campaignId, name: "Aria", data: {} },
        { userId: p2, campaignId, name: "Bo", data: {} },
      ])
      .returning({ id: characters.id });
    sessionId = (await sessions.createSession(dm, campaignId, {}, { started: true }))!.id;
    // The cards are placed by a save, which gives each its own stash entry.
    await sessions.updateSession(sessionId, dm, {
      data: { items: [{ name: "Map", description: "Old map", visibleTo: "dm" }], equipment: [{ name: "Blade", type: "weapon", visibleTo: "dm" }] },
    });
    const data = await stored();
    map = data.items[0].stashId!;
    blade = data.equipment[0].stashId!;
  });

  afterAll(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions RESTART IDENTITY CASCADE`);
    await release();
  });

  it("shows on the card an item given from Manage, and the player has it as received once it is found", async () => {
    await chars.dmGiveItem(aria, dm, campaignId, { name: "Map", description: "Old map", stashId: map }, { move: true });

    expect(holders((await read()).items[0])).toEqual({ givenTo: ["Aria"], givenToRefs: [{ id: aria, name: "Aria" }] });
    // The stored copy is not written by a give outside play.
    expect((await stored()).items[0].givenTo ?? []).toEqual([]);
    // Not found in this session yet: the DM's hidden card stays hidden, also from its holder.
    expect(await received(p1)).toEqual([]);

    const before = await read();
    await sessions.updateSession(sessionId, dm, { data: { items: before.items.map((it) => ({ ...it, found: true })) }, base: { items: before.items } });
    expect(await received(p1)).toEqual(["Map"]);
    expect(await received(p2)).toEqual([]);
  });

  it("drops a holder from the card once the item is taken back from Manage", async () => {
    await chars.dmGiveItem(aria, dm, campaignId, { name: "Map", description: "Old map", stashId: map }, { move: false });
    await chars.dmGiveItem(bo, dm, campaignId, { name: "Map", description: "Old map", stashId: map }, { move: false });
    expect((await read()).items[0].givenTo).toEqual(["Aria", "Bo"]);

    expect(await chars.dmRemoveItem(aria, dm, campaignId, { name: "Map", stashId: map })).toEqual({ taken: true });
    expect(holders((await read()).items[0])).toEqual({ givenTo: ["Bo"], givenToRefs: [{ id: bo, name: "Bo" }] });
    expect(await received(p1)).toEqual([]);
  });

  it("does not believe a stale stored copy, and shows equipment given from the stash in the stash's placements", async () => {
    // Play mode said Bo has the Blade, and someone took it back elsewhere.
    const data = await stored();
    await db
      .update(gameSessions)
      .set({ data: { ...data, equipment: [{ ...data.equipment[0], givenTo: ["Bo"], givenToRefs: [{ id: bo, name: "Bo" }] }] } as Rec })
      .where(eq(gameSessions.id, sessionId));
    expect((await read()).equipment[0].givenTo).toEqual([]);
    expect(await received(p2)).toEqual([]);

    await chars.dmGiveEquipment(aria, dm, campaignId, { name: "Blade", type: "weapon", stashId: blade }, { move: true });
    expect((await read()).equipment[0].givenTo).toEqual(["Aria"]);
    const entry = (await listStash(campaignId)).find((e) => e.id === blade)!;
    expect(entry.placements[0].givenTo).toEqual(["Aria"]);
  });

  it("an entry placed again in a later session as hidden prep does not reach its holder there, also after an editor save", async () => {
    // Session 1: Aria is handed the Map and the Blade in play (the server
    // gives, then the card is saved with the holder against the card as it
    // was shown before), and the session is locked.
    const one = await read();
    await chars.dmGiveItem(aria, dm, campaignId, { name: "Map", description: "Old map", stashId: map }, { move: true });
    await chars.dmGiveEquipment(aria, dm, campaignId, { name: "Blade", type: "weapon", stashId: blade }, { move: true });
    const ariaRef = [{ id: aria, name: "Aria" }];
    await sessions.updateSession(sessionId, dm, {
      data: {
        items: one.items.map((it) => ({ ...it, found: true, givenTo: ["Aria"], givenToRefs: ariaRef })),
        equipment: one.equipment.map((eq) => ({ ...eq, givenTo: ["Aria"], givenToRefs: ariaRef })),
      },
      base: { items: one.items, equipment: one.equipment },
    });
    expect(holders((await stored()).equipment[0])).toEqual({ givenTo: ["Aria"], givenToRefs: ariaRef });
    expect(await sessions.lockSession(sessionId, dm)).toBe(true);

    // Session 2, the newest active one: the DM places both again, hidden.
    const two = (await sessions.createSession(dm, campaignId, {}, { started: true }))!.id;
    const hidden = { sessionId: two, plannedLocation: "", day: null, time: null, visibleTo: "dm", notes: "" };
    expect(await placeStashEntry(campaignId, map, hidden)).toBe("placed");
    expect(await placeStashEntry(campaignId, blade, hidden)).toBe("placed");
    const prep = (await sessions.getSessionById(two, dm))!.data;
    // The DM's card says who holds them now.
    expect(prep.items[0].givenTo).toEqual(["Aria"]);
    expect(prep.equipment[0].givenTo).toEqual(["Aria"]);

    const expected = { items: [["Map", 1]], equipment: [["Blade", 1]], seen: [["Map", 1], ["Blade", 1]] };
    expect(await loot(p1)).toEqual(expected);

    // An editor save of session 2 that changes something else does not write
    // the holders it was shown into the card as a hand-over there.
    const saved = await sessions.updateSession(two, dm, {
      data: { items: prep.items.map((it) => ({ ...it, notes: "Later" })), equipment: prep.equipment.map((eq) => ({ ...eq, notes: "Later" })) },
      base: { items: prep.items, equipment: prep.equipment },
    });
    expect(saved?.session.data.equipment[0]).toMatchObject({ notes: "Later", givenTo: ["Aria"] });
    const [row] = await db.select({ data: gameSessions.data }).from(gameSessions).where(eq(gameSessions.id, two));
    const twoStored = row.data as { items: Card[]; equipment: Card[] };
    expect([twoStored.items[0].givenTo ?? [], twoStored.equipment[0].givenTo ?? []]).toEqual([[], []]);
    expect(await loot(p1)).toEqual(expected);
  });

  it("equipment given from Manage is not shown under a session whose card is hidden, and a take-back drops it", async () => {
    await chars.dmGiveEquipment(aria, dm, campaignId, { name: "Blade", type: "weapon", stashId: blade }, { move: true });
    expect((await read()).equipment[0].givenTo).toEqual(["Aria"]);
    expect(await loot(p1)).toEqual({ items: [], equipment: [["Blade", null]], seen: [] });

    // Handed over in play (to the one who has it, so the card shows her
    // already): the card names Aria, so she sees it here as received.
    const before = await read();
    await sessions.updateSession(sessionId, dm, {
      data: { equipment: before.equipment.map((eq) => ({ ...eq, givenTo: ["Aria"], givenToRefs: [{ id: aria, name: "Aria" }] })) },
    });
    expect(await loot(p1)).toEqual({ items: [], equipment: [["Blade", 1]], seen: [["Blade", 1]] });

    // Taken back from Manage: the card still names her, but she no longer has it.
    expect(await chars.dmRemoveEquipment(aria, dm, campaignId, { name: "Blade", stashId: blade })).toEqual({ taken: true });
    expect(await loot(p1)).toEqual({ items: [], equipment: [], seen: [] });
  });

  it("keeps the stored holders of a card without a stash entry", async () => {
    const data = await stored();
    await db
      .update(gameSessions)
      .set({ data: { ...data, items: [{ name: "Old note", stashId: null, givenTo: ["Bo"], givenToRefs: [{ id: bo, name: "Bo" }] }] } as Rec })
      .where(eq(gameSessions.id, sessionId));
    expect((await read()).items[0].givenTo).toEqual(["Bo"]);
  });

  it("an editor save made before a give from Manage keeps the give, without a conflict, and the stored copy is left as play mode wrote it", async () => {
    const before = await read();
    await chars.dmGiveItem(bo, dm, campaignId, { name: "Map", description: "Old map", stashId: map }, { move: true });

    const items = before.items.map((it) => ({ ...it, notes: "Under the floor" }));
    const out = await sessions.updateSession(sessionId, dm, { data: { items }, base: { items: before.items } });
    expect(out?.conflicts).toEqual([]);
    expect(out?.session.data.items[0]).toMatchObject({ notes: "Under the floor", givenTo: ["Bo"] });
    expect((await stored()).items[0]).toMatchObject({ notes: "Under the floor", givenTo: [], givenToRefs: [] });
  });
});
