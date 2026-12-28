import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { RulesDefinition, StealRules } from "@/systems/types";
import { PACK_ROW_ID_PATTERN } from "@/lib/schemas/character";

const ANY_ID = expect.stringMatching(PACK_ROW_ID_PATTERN);

// Stealing from companions and the DM's release of the long rest,
// against a real Postgres: the two rolls with a fixed die, what the thief
// sees, what moves, the spent try, the target's "someone tried", the DM's
// log, and that a long rest (released by the DM in a campaign) gives the try
// back. Same setup as the other *.db.test.ts files.

const url = process.env.TEST_DATABASE_URL;
const ROPE_ID = "111111111111";
const TORCH_ID = "222222222222";

describe.skipIf(!url)("stealing and the released long rest (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql, eq } = await import("drizzle-orm");
  const { users, campaigns, characters, campaignItems, campaignThefts } = await import("@/lib/db/schema");
  const { getStealView, stealOpen, stealTake, stealClose, markTheftTriesSeen, getCampaignThefts, clearTheftLog, THEFT_LOG_KEEP } = await import("./steal");
  const { restCharacter, dmResetSteal, dmReleaseLongRest } = await import("./characters");
  const { CodedHttpError } = await import("@/lib/api/http-error");
  const { SYSTEMS } = await import("@/systems");
  const { lockCampaign } = await import("./campaigns");
  const { holdInTransaction, waitForRowLockWaiters } = await import("@/lib/db/test-database-lock");

  const steal: StealRules = {
    skill: "Sleight of Hand",
    against: "Perception",
    minSkill: 1,
    dcBase: 10,
    dcMin: 13,
    bonusAttribute: "Dexterity",
    bonusDivisor: 2,
    bonusClasses: ["Rogue"],
  };
  const rules: RulesDefinition = {
    ...SYSTEMS.example.rules,
    rest: {
      short: { hpDice: "1D6", hpFull: false, arcanaGain: 0, arcanaFull: false, weakenedDown: 0, weakenedClear: false, refillTransforms: false },
      long: { hpDice: "", hpFull: true, arcanaGain: 0, arcanaFull: false, weakenedDown: 0, weakenedClear: false, refillTransforms: false },
      bleedingBlocks: true,
      dmReleasesLong: true,
    },
    steal,
  };
  const game = { rules, transformsFor: () => undefined };
  const die = (n: number) => () => n;

  let release: () => Promise<void> = async () => {};
  let dm: string;
  let p1: string;
  let p2: string;
  let p3: string;
  let campaignId: number;
  let blade: number;
  /** A quest entry p2's character holds active, and one it holds archived. */
  let map: number;
  let letter: number;
  /** p1's character, the thief: Sleight of Hand 3. */
  let thief: number;
  /** p2's character, the target: Perception 2 (DC 13). */
  let target: number;
  /** The DM's own character in the campaign. */
  let dmChar: number;
  /** p3's character in another campaign. */
  let outsider: number;

  const stored = async (id: number) => (await db.select({ data: characters.data }).from(characters).where(eq(characters.id, id)))[0]?.data as Record<string, unknown>;
  const setData = (id: number, data: Record<string, unknown>) => db.update(characters).set({ data: sql`${characters.data} || ${JSON.stringify(data)}::jsonb` }).where(eq(characters.id, id));
  const code = async (p: Promise<unknown>): Promise<string> => {
    try {
      await p;
    } catch (e) {
      if (e instanceof CodedHttpError) return `${e.status} ${e.code}`;
      throw e;
    }
    return "no error";
  };

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
    const [{ count }] = Array.from(await db.execute(sql`SELECT count(*)::int AS count FROM characters`)) as { count: number }[];
    if (count > 0) throw new Error("TEST_DATABASE_URL must point at an empty throwaway database");
  }, 600_000);

  const truncate = () => db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, campaign_thefts, app_settings RESTART IDENTITY CASCADE`);

  beforeEach(async () => {
    await truncate();
    [{ id: dm }, { id: p1 }, { id: p2 }, { id: p3 }] = await db
      .insert(users)
      .values([{ name: "DM" }, { name: "P1" }, { name: "P2" }, { name: "P3" }])
      .returning({ id: users.id });
    const [c1, c2] = await db.insert(campaigns).values([{ userId: dm, name: "Test" }, { userId: dm, name: "Other" }]).returning({ id: campaigns.id });
    campaignId = c1.id;
    [{ id: blade }, { id: map }, { id: letter }] = await db
      .insert(campaignItems)
      .values([
        { campaignId, kind: "equipment", data: { name: "Frost Blade", type: "weapon", damage: "1d8" } },
        { campaignId, kind: "quest", data: { name: "Map", description: "Secret" } },
        { campaignId, kind: "quest", data: { name: "Letter", description: "Sealed" } },
      ])
      .returning({ id: campaignItems.id });
    [{ id: thief }, { id: target }, { id: dmChar }, { id: outsider }] = await db
      .insert(characters)
      .values([
        { userId: p1, campaignId, name: "Tjuven", data: { hp: 5, maxHp: 10, skills: { "Sleight of Hand": 3 }, inventory: [{ name: "Bread", description: "", quantity: 1 }] } },
        {
          userId: p2,
          campaignId,
          name: "Offret",
          data: {
            hp: 10,
            maxHp: 10,
            skills: { Perception: 2 },
            dmEquipment: [{ name: "Frost Blade", type: "weapon", stashId: blade }],
            inventory: [{ name: "Rope", description: "Fifty feet", quantity: 3, id: ROPE_ID }, { name: "Torch", description: "", quantity: 1, id: TORCH_ID }],
            questItems: [{ name: "Map", description: "Secret", stashId: map }],
            questItemsArchived: [{ name: "Letter", description: "Sealed", stashId: letter }],
          },
        },
        { userId: dm, campaignId, name: "Tor", data: { hp: 10, maxHp: 10, skills: { "Sleight of Hand": 2 }, inventory: [{ name: "Gem", quantity: 1 }] } },
        { userId: p3, campaignId: c2.id, name: "Utanför", data: { inventory: [{ name: "Coin", quantity: 1 }] } },
      ])
      .returning({ id: characters.id });
  });

  afterAll(async () => {
    await truncate();
    await release();
  });

  it("shows the companions one may steal from: not the thief, not the DM's characters, not another campaign's", async () => {
    const view = await getStealView(thief, p1, steal);
    expect(view).toMatchObject({ state: null, canTry: true, bag: null, noticed: 0 });
    expect(view?.companions).toEqual([{ id: target, name: "Offret" }]);
    // The DM's own character steals too, from the players only.
    expect((await getStealView(dmChar, dm, steal))?.companions.map((c) => c.id).sort()).toEqual([thief, target].sort());
    // Only the owner: the DM does not see a player's view.
    expect(await getStealView(thief, dm, steal)).toBeNull();
  });

  it("a failed open spends the try, and the target learns that someone tried, not who", async () => {
    const res = await stealOpen(thief, p1, target, steal, die(5));
    expect(res.roll).toEqual({ natural: 5, skill: 3, bonus: 0, total: 8, success: false });
    expect(res).not.toHaveProperty("dc");
    expect(res.view).toMatchObject({ state: { targetId: target, opened: false, done: true }, canTry: false, bag: null });
    expect(await code(stealOpen(thief, p1, target, steal, die(20)))).toBe("409 stealUsed");

    const seen = await getStealView(target, p2, steal);
    expect(seen?.noticed).toBe(1);
    // A count, never who: the thief shows only as a companion one may steal from.
    expect(seen?.companions).toEqual([{ id: thief, name: "Tjuven" }]);
    expect(Object.keys(seen ?? {}).sort()).toEqual(["bag", "canTry", "companions", "expired", "noticed", "state"]);
    expect(await markTheftTriesSeen(target, p1)).toBe(false);
    expect(await markTheftTriesSeen(target, p2)).toBe(true);
    expect((await getStealView(target, p2, steal))?.noticed).toBe(0);
  });

  it("an opened bag shows names only, never an archived quest item, a description or a count", async () => {
    const res = await stealOpen(thief, p1, target, steal, die(10));
    expect(res.roll.success).toBe(true);
    expect(res.view.bag).toEqual({
      targetId: target,
      targetName: "Offret",
      items: [
        { key: `q${map}`, kind: "quest", name: "Map", take: { kind: "quest", name: "Map", stashId: map } },
        { key: `e${blade}`, kind: "equipment", name: "Frost Blade", take: { kind: "equipment", name: "Frost Blade", stashId: blade } },
        { key: `i:${ROPE_ID}`, kind: "inventory", name: "Rope", take: { kind: "inventory", rowId: ROPE_ID } },
        { key: `i:${TORCH_ID}`, kind: "inventory", name: "Torch", take: { kind: "inventory", rowId: TORCH_ID } },
      ],
      minutes: 5,
      msLeft: expect.any(Number),
    });
    expect(JSON.stringify(res.view)).not.toMatch(/Secret|Letter|Sealed|Fifty|quantity/);
    // Nothing for the target to read on a success.
    expect((await getStealView(target, p2, steal))?.noticed).toBe(0);
    expect(await code(stealOpen(thief, p1, target, steal, die(10)))).toBe("409 stealBagOpen");
  });

  it("a successful take moves a pack row whole and spends the try", async () => {
    await stealOpen(thief, p1, target, steal, die(10));
    const res = await stealTake(thief, p1, { kind: "inventory", rowId: ROPE_ID }, steal, die(10));
    expect(res).toMatchObject({ step: "take", itemName: "Rope", carried: true, roll: { success: true } });
    // Both packs are written, so every row has an id after.
    expect((await stored(target)).inventory).toEqual([{ name: "Torch", description: "", quantity: 1, id: TORCH_ID }]);
    expect((await stored(thief)).inventory).toEqual([
      { name: "Bread", description: "", quantity: 1, id: ANY_ID },
      { name: "Rope", description: "Fifty feet", quantity: 3, id: ANY_ID },
    ]);
    expect(res.view).toMatchObject({ state: { done: true }, canTry: false, bag: null });
    expect(await code(stealTake(thief, p1, { kind: "inventory", rowId: TORCH_ID }, steal, die(20)))).toBe("409 stealUsed");
  });

  it("takes DM equipment with its stash entry", async () => {
    await stealOpen(thief, p1, target, steal, die(10));
    await stealTake(thief, p1, { kind: "equipment", name: "Frost Blade", stashId: blade }, steal, die(15));
    expect((await stored(target)).dmEquipment).toEqual([]);
    expect((await stored(thief)).dmEquipment).toEqual([{ name: "Frost Blade", type: "weapon", stashId: blade }]);
  });

  it("a failed take moves nothing, spends the try and tells the target", async () => {
    await setData(thief, { skills: { "Sleight of Hand": 30 } });
    await stealOpen(thief, p1, target, steal, die(10));
    const res = await stealTake(thief, p1, { kind: "inventory", rowId: TORCH_ID }, steal, die(1));
    expect(res.roll).toMatchObject({ natural: 1, success: false });
    expect((await stored(target)).inventory).toHaveLength(2);
    expect((await getStealView(target, p2, steal))?.noticed).toBe(1);
  });

  it("the DC is 10 + Perception, never below 13, and a natural 20 always succeeds", async () => {
    await setData(target, { skills: { Perception: 4 } });
    expect((await stealOpen(thief, p1, target, steal, die(10))).roll.success).toBe(false);
    await dmResetSteal(thief, dm, campaignId);
    expect((await stealOpen(thief, p1, target, steal, die(11))).roll.success).toBe(true);
    const log = await getCampaignThefts(campaignId, dm);
    expect(log?.map((e) => e.dc)).toEqual([14, 14]);

    await setData(target, { skills: { Perception: 40 } });
    await dmResetSteal(thief, dm, campaignId);
    expect((await stealOpen(thief, p1, target, steal, die(20))).roll.success).toBe(true);
  });

  it("refuses a target that is not a companion, and a thief without the skill, before any roll", async () => {
    expect(await code(stealOpen(thief, p1, dmChar, steal, die(20)))).toBe("400 stealTargetInvalid");
    expect(await code(stealOpen(thief, p1, outsider, steal, die(20)))).toBe("400 stealTargetInvalid");
    expect(await code(stealOpen(thief, p1, thief, steal, die(20)))).toBe("400 stealTargetInvalid");
    expect(await code(stealOpen(thief, p2, target, steal, die(20)))).toBe("404 notFound");
    expect(await code(stealOpen(outsider, p3, thief, steal, die(20)))).toBe("400 stealTargetInvalid");
    await setData(thief, { skills: {} });
    expect(await code(stealOpen(thief, p1, target, steal, die(20)))).toBe("409 stealNoSkill");
    expect(await db.select().from(campaignThefts)).toEqual([]);
  });

  it("a take needs an open bag, and a thing the target does not hold costs no roll", async () => {
    expect(await code(stealTake(thief, p1, { kind: "inventory", rowId: ROPE_ID }, steal, die(20)))).toBe("409 stealBagClosed");
    await stealOpen(thief, p1, target, steal, die(10));
    expect(await code(stealTake(thief, p1, { kind: "inventory", rowId: "999999999999" }, steal, die(20)))).toBe("404 itemNotHeld");
    expect(await code(stealTake(thief, p1, { kind: "equipment", name: "Map" }, steal, die(20)))).toBe("404 itemNotHeld");
    expect((await getStealView(thief, p1, steal))?.state).toEqual({ targetId: target, opened: true, done: false, openedAt: expect.any(String) });
  });

  it("over the account's data budget, a successful take moves nothing but still spends the try", async () => {
    const { setSettings, DEFAULT_LIMITS } = await import("@/lib/db/queries/app-settings");
    const { accountDataBytes } = await import("@/lib/api/data-budget");
    await setSettings({ limits: { ...DEFAULT_LIMITS, accountMb: 1 } });
    await setData(target, { inventory: [{ name: "Tome", description: "y".repeat(2000), quantity: 1, id: "333333333333" }] });
    await stealOpen(thief, p1, target, steal, die(10));
    // p1's account a kilobyte under the budget, in a character in the trash.
    const [filler] = await db.insert(characters).values({ userId: p1, name: "Filler", data: { background: "" }, deletedAt: new Date() }).returning({ id: characters.id });
    const room = 1024 * 1024 - (await accountDataBytes(db, p1));
    await db.update(characters).set({ data: { background: "x".repeat(room - 1024) } }).where(eq(characters.id, filler.id));
    const res = await stealTake(thief, p1, { kind: "inventory", rowId: "333333333333" }, steal, die(15));
    expect(res).toMatchObject({ roll: { success: true }, carried: false, view: { state: { done: true } } });
    expect((await stored(target)).inventory).toHaveLength(1);
    expect((await getCampaignThefts(campaignId, dm))?.[0]).toMatchObject({ step: "take", success: true, carried: false });
  });

  it("the DM's log has every roll with the names; nobody else reads it", async () => {
    await stealOpen(thief, p1, target, steal, die(10));
    await stealTake(thief, p1, { kind: "inventory", rowId: TORCH_ID }, steal, die(2));
    const log = await getCampaignThefts(campaignId, dm);
    expect(log).toMatchObject([
      { thief: "Tjuven", target: "Offret", step: "take", itemName: "Torch", natural: 2, skill: 3, bonus: 0, total: 5, dc: 13, success: false },
      { thief: "Tjuven", target: "Offret", step: "open", itemName: null, natural: 10, total: 13, success: true },
    ]);
    expect(await getCampaignThefts(campaignId, p1)).toBeNull();
  });

  it("in a campaign the owner's long rest waits for the DM, uses the release up and gives the try back", async () => {
    await stealOpen(thief, p1, target, steal, die(5));
    expect(await restCharacter(thief, p1, "long", game, die(3))).toEqual({ ok: false, reason: "waiting" });
    // A short rest does not wait.
    expect((await restCharacter(thief, p1, "short", game, die(3))).ok).toBe(true);

    expect(await dmReleaseLongRest(p1, campaignId)).toBeNull();
    expect(await dmReleaseLongRest(dm, campaignId)).toBe(3);
    expect((await stored(target)).longRestReleasedIn).toBe(campaignId);
    expect((await restCharacter(thief, p1, "long", game, die(3))).ok).toBe(true);
    expect(await stored(thief)).toMatchObject({ hp: 10, stealing: null, longRestReleasedIn: null });
    expect(await restCharacter(thief, p1, "long", game, die(3))).toEqual({ ok: false, reason: "waiting" });
    expect((await getStealView(thief, p1, steal))?.canTry).toBe(true);
  });

  it("the DM gives a long rest at any time, and outside a campaign the owner rests as before", async () => {
    await stealOpen(thief, p1, target, steal, die(5));
    expect((await restCharacter(thief, dm, "long", game, die(3))).ok).toBe(true);
    expect((await stored(thief)).stealing).toBeNull();
    // The answer says when a spent try came back, so the toast names it.
    expect(await restCharacter(thief, dm, "long", game, die(3))).toMatchObject({ ok: true, stealReset: false });
    const spent = { stealing: { targetId: target, opened: true, done: true } };
    await db.update(characters).set({ data: sql`${characters.data} || ${JSON.stringify(spent)}::jsonb` }).where(eq(characters.id, thief));
    expect(await restCharacter(thief, dm, "short", game, die(3))).toMatchObject({ ok: true, stealReset: false });
    expect(await restCharacter(thief, dm, "long", game, die(3))).toMatchObject({ ok: true, stealReset: true });
    // The DM's own character in the DM's campaign.
    expect((await restCharacter(dmChar, dm, "long", game, die(3))).ok).toBe(true);
    await db.update(characters).set({ campaignId: null }).where(eq(characters.id, target));
    expect((await restCharacter(target, p2, "long", game, die(3))).ok).toBe(true);
    // Without the release in the rules, nothing waits.
    const free = { ...game, rules: { ...rules, rest: { ...rules.rest!, dmReleasesLong: false } } };
    expect((await restCharacter(thief, p1, "long", free, die(3))).ok).toBe(true);
  });

  it("a release is for its campaign only: a character that moves on does not take it along", async () => {
    await dmReleaseLongRest(dm, campaignId);
    const [other] = await db.insert(campaigns).values({ userId: p3, name: "Elsewhere" }).returning({ id: campaigns.id });
    await db.update(characters).set({ campaignId: other.id }).where(eq(characters.id, thief));
    expect(await restCharacter(thief, p1, "long", game, die(3))).toEqual({ ok: false, reason: "waiting" });
  });

  it("logs the name of the row that moved, not the name the request sends", async () => {
    await stealOpen(thief, p1, target, steal, die(10));
    const res = await stealTake(thief, p1, { kind: "equipment", name: "Rusty spoon", stashId: blade }, steal, die(15));
    expect(res.itemName).toBe("Frost Blade");
    expect((await getCampaignThefts(campaignId, dm))?.[0]).toMatchObject({ step: "take", itemName: "Frost Blade" });
  });

  it("a bag opened on a companion who is gone no longer counts: a new one opens, and the DM can reset an open bag", async () => {
    await stealOpen(thief, p1, target, steal, die(10));
    await db.update(characters).set({ deletedAt: new Date() }).where(eq(characters.id, target));
    const view = await getStealView(thief, p1, steal);
    expect(view).toMatchObject({ canTry: true, bag: null });
    const [{ id: third }] = await db
      .insert(characters)
      .values({ userId: p3, campaignId, name: "Tredje", data: { inventory: [{ name: "Lute", quantity: 1 }] } })
      .returning({ id: characters.id });
    expect((await stealOpen(thief, p1, third, steal, die(10))).view.bag?.targetName).toBe("Tredje");
    expect(await dmResetSteal(thief, dm, campaignId)).not.toBeNull();
    expect((await stored(thief)).stealing).toBeNull();
  });

  it("the DM resets a try; another user cannot", async () => {
    await stealOpen(thief, p1, target, steal, die(5));
    expect(await dmResetSteal(thief, p1, campaignId)).toBeNull();
    expect((await stored(thief)).stealing).toMatchObject({ done: true });
    expect(await dmResetSteal(thief, dm, campaignId)).not.toBeNull();
    expect((await stored(thief)).stealing).toBeNull();
  });

  // Closing the dialog with a bag open ends the try,
  // also when nothing was taken.
  describe("closing the dialog with a bag open", () => {
    it("spends the try without a roll, moves nothing and logs nothing", async () => {
      await stealOpen(thief, p1, target, steal, die(10));
      const before = { thief: await stored(thief), target: await stored(target) };
      const res = await stealClose(thief, p1, steal);
      expect(res.view).toMatchObject({ state: { targetId: target, opened: true, done: true }, canTry: false, bag: null });
      expect((await stored(thief)).inventory).toEqual(before.thief.inventory);
      expect(await stored(target)).toEqual(before.target);
      expect((await getCampaignThefts(campaignId, dm))?.map((e) => `${e.step} ${e.success}`)).toEqual(["open true"]);
      // Nothing for the target to read either.
      expect((await getStealView(target, p2, steal))?.noticed).toBe(0);
    });

    it("after it a new open and a take are refused, and the view has no bag", async () => {
      await stealOpen(thief, p1, target, steal, die(10));
      await stealClose(thief, p1, steal);
      expect(await code(stealOpen(thief, p1, target, steal, die(20)))).toBe("409 stealUsed");
      expect(await code(stealTake(thief, p1, { kind: "inventory", rowId: ROPE_ID }, steal, die(20)))).toBe("409 stealUsed");
      expect(await getStealView(thief, p1, steal)).toMatchObject({ canTry: false, bag: null, state: { done: true } });
    });

    it("is idempotent, and a no-op with no bag open", async () => {
      // Never tried.
      expect((await stealClose(thief, p1, steal)).view).toMatchObject({ state: null, canTry: true, bag: null });
      expect((await stored(thief)).stealing).toBeUndefined();
      // A failed open: already spent, nothing changes.
      await stealOpen(thief, p1, target, steal, die(5));
      const spent = (await stored(thief)).stealing;
      await stealClose(thief, p1, steal);
      expect((await stored(thief)).stealing).toEqual(spent);
      // A bag closed twice.
      await dmResetSteal(thief, dm, campaignId);
      await stealOpen(thief, p1, target, steal, die(10));
      await stealClose(thief, p1, steal);
      const closed = await stored(thief);
      expect((await stealClose(thief, p1, steal)).view).toMatchObject({ state: { done: true }, bag: null });
      expect(await stored(thief)).toEqual(closed);
      // Outside a campaign, and without steal rules, it still answers with the view.
      await db.update(characters).set({ campaignId: null }).where(eq(characters.id, thief));
      expect((await stealClose(thief, p1, null)).view).toMatchObject({ canTry: false, bag: null });
    });

    it("a bag on a companion who is gone does not count: closing leaves the try", async () => {
      await stealOpen(thief, p1, target, steal, die(10));
      await db.update(characters).set({ deletedAt: new Date() }).where(eq(characters.id, target));
      expect((await stealClose(thief, p1, steal)).view).toMatchObject({ canTry: true, bag: null, state: { opened: true, done: false } });
    });

    it("another user's character, or one in the trash, is a 404", async () => {
      await stealOpen(thief, p1, target, steal, die(10));
      expect(await code(stealClose(thief, p2, steal))).toBe("404 notFound");
      expect(await code(stealClose(thief, dm, steal))).toBe("404 notFound");
      expect(await code(stealClose(999_999, p1, steal))).toBe("404 notFound");
      expect((await stored(thief)).stealing).toMatchObject({ done: false });
      await db.update(characters).set({ deletedAt: new Date() }).where(eq(characters.id, thief));
      expect(await code(stealClose(thief, p1, steal))).toBe("404 notFound");
    });

    it("a close queued before a take wins: the take is refused and nothing moves", async () => {
      await stealOpen(thief, p1, target, steal, die(10));
      const holder = await holdInTransaction(async (tx) => {
        await tx.select({ id: characters.id }).from(characters).where(eq(characters.id, thief)).for("update");
      });
      const closing = code(stealClose(thief, p1, steal));
      await waitForRowLockWaiters(url, 1);
      const taking = code(stealTake(thief, p1, { kind: "inventory", rowId: ROPE_ID }, steal, die(20)));
      await waitForRowLockWaiters(url, 2);
      await holder.commit();
      expect(await closing).toBe("no error");
      expect(await taking).toBe("409 stealUsed");
      expect((await stored(target)).inventory).toHaveLength(2);
      expect((await stored(thief)).stealing).toMatchObject({ done: true });
    });

    it("a close and a take at once: exactly one wins, and the try is spent", async () => {
      for (let i = 0; i < 6; i++) {
        await dmResetSteal(thief, dm, campaignId);
        await setData(target, { inventory: [{ name: "Rope", description: "", quantity: 1, id: ROPE_ID }, { name: "Torch", description: "", quantity: 1, id: TORCH_ID }] });
        await setData(thief, { inventory: [] });
        await stealOpen(thief, p1, target, steal, die(10));
        const take = () => code(stealTake(thief, p1, { kind: "inventory", rowId: ROPE_ID }, steal, die(20)));
        const close = () => code(stealClose(thief, p1, steal));
        const [a, b] = i % 2 === 0 ? await Promise.all([take(), close()]) : (await Promise.all([close(), take()])).reverse();
        expect(b).toBe("no error");
        const moved = ((await stored(thief)).inventory as unknown[]).length === 1;
        // The take won (the Rope moved) or the close did (the take is refused).
        expect(a).toBe(moved ? "no error" : "409 stealUsed");
        expect(((await stored(target)).inventory as unknown[]).length).toBe(moved ? 1 : 2);
        expect((await stored(thief)).stealing).toMatchObject({ opened: true, done: true });
      }
    });

    it("the next long rest gives the try back", async () => {
      await stealOpen(thief, p1, target, steal, die(10));
      await stealClose(thief, p1, steal);
      await dmReleaseLongRest(dm, campaignId);
      expect((await restCharacter(thief, p1, "long", game, die(3))).ok).toBe(true);
      expect((await getStealView(thief, p1, steal))?.canTry).toBe(true);
    });
  });

  // The bag's time limit: an opened bag stays open for the rules'
  // bagOpenMinutes (5 when the block has none) after the roll that opened it,
  // by the database's clock; after that it is a spent try, which the next
  // take, open or close writes. A state without openedAt (a bag opened
  // before the limit) counts as expired.
  describe("the bag's time limit", () => {
    /** An ISO time `minutes` before the database's clock. */
    const ago = async (minutes: number): Promise<string> => {
      const [{ at }] = Array.from(
        await db.execute(sql`SELECT to_char((clock_timestamp() - make_interval(secs => ${minutes * 60})) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at`),
      ) as { at: string }[];
      return at;
    };
    const openedSince = async (minutes: number): Promise<void> => {
      await stealOpen(thief, p1, target, steal, die(10));
      await setData(thief, { stealing: { targetId: target, opened: true, done: false, openedAt: await ago(minutes) } });
    };
    const takes = async (): Promise<number> =>
      (await db.select({ id: campaignThefts.id }).from(campaignThefts).where(eq(campaignThefts.step, "take"))).length;

    it("an open stores when it opened, by the database's clock, and the view says how long the bag has left", async () => {
      const [{ before }] = Array.from(await db.execute(sql`SELECT (extract(epoch FROM clock_timestamp()) * 1000)::float8 AS before`)) as { before: number }[];
      const res = await stealOpen(thief, p1, target, steal, die(10));
      const at = Date.parse(String(((await stored(thief)).stealing as { openedAt?: string }).openedAt));
      expect(at).toBeGreaterThanOrEqual(Math.floor(Number(before)));
      expect(at - Number(before)).toBeLessThan(10_000);
      expect(res.view).toMatchObject({ expired: false, canTry: true, state: { opened: true, done: false } });
      expect(res.view.bag?.minutes).toBe(5);
      expect(res.view.bag?.msLeft).toBeGreaterThan(4 * 60_000);
      expect(res.view.bag?.msLeft).toBeLessThanOrEqual(5 * 60_000);
    });

    it("a take before the limit works", async () => {
      await openedSince(4);
      const res = await stealTake(thief, p1, { kind: "inventory", rowId: ROPE_ID }, steal, die(10));
      expect(res).toMatchObject({ itemName: "Rope", carried: true, roll: { success: true } });
      expect(res.view).toMatchObject({ state: { done: true }, bag: null, expired: false });
    });

    it("a take after the limit is 409 stealUsed, writes the spent try, rolls nothing and moves nothing", async () => {
      await openedSince(6);
      expect(await code(stealTake(thief, p1, { kind: "inventory", rowId: ROPE_ID }, steal, die(20)))).toBe("409 stealUsed");
      expect((await stored(thief)).stealing).toMatchObject({ targetId: target, opened: true, done: true });
      expect(((await stored(target)).inventory as unknown[]).length).toBe(2);
      expect(await takes()).toBe(0);
      expect(await getStealView(thief, p1, steal)).toMatchObject({ state: { done: true }, expired: false, canTry: false, bag: null });
    });

    it("after the limit the view has no bag and shows the try as spent, until a close writes it", async () => {
      await openedSince(6);
      expect(await getStealView(thief, p1, steal)).toMatchObject({ state: { opened: true, done: true }, expired: true, canTry: false, bag: null });
      // Read only: the view writes nothing.
      expect((await stored(thief)).stealing).toMatchObject({ done: false });
      expect((await stealClose(thief, p1, steal)).view).toMatchObject({ state: { done: true }, expired: false, bag: null });
      expect((await stored(thief)).stealing).toMatchObject({ done: true });
    });

    it("an expired bag on a companion who is gone is spent too: an open of another is refused and writes it, and so does a close", async () => {
      await openedSince(6);
      await db.update(characters).set({ deletedAt: new Date() }).where(eq(characters.id, target));
      const [{ id: other }] = await db
        .insert(characters)
        .values({ userId: p3, campaignId, name: "Annan", data: { skills: { Perception: 1 } } })
        .returning({ id: characters.id });
      expect(await code(stealOpen(thief, p1, other, steal, die(20)))).toBe("409 stealUsed");
      expect((await stored(thief)).stealing).toMatchObject({ targetId: target, done: true });
      await setData(thief, { stealing: { targetId: target, opened: true, done: false, openedAt: await ago(6) } });
      await stealClose(thief, p1, steal);
      expect((await stored(thief)).stealing).toMatchObject({ done: true });
    });

    it("an old open bag without openedAt counts as expired: an open and a take are 409 stealUsed and write the spent try", async () => {
      await setData(thief, { stealing: { targetId: target, opened: true, done: false } });
      expect(await getStealView(thief, p1, steal)).toMatchObject({ state: { done: true }, expired: true, bag: null, canTry: false });
      expect(await code(stealTake(thief, p1, { kind: "inventory", rowId: ROPE_ID }, steal, die(20)))).toBe("409 stealUsed");
      expect((await stored(thief)).stealing).toEqual({ targetId: target, opened: true, done: true });

      await setData(thief, { stealing: { targetId: target, opened: true, done: false, openedAt: "not a time" } });
      expect(await code(stealOpen(thief, p1, target, steal, die(20)))).toBe("409 stealUsed");
      expect((await stored(thief)).stealing).toMatchObject({ done: true });
      expect(await takes()).toBe(0);
    });

    it("the rules' bagOpenMinutes sets the limit, and a block without it gives 5", async () => {
      await openedSince(2);
      const short: StealRules = { ...steal, bagOpenMinutes: 1 };
      expect(steal.bagOpenMinutes).toBeUndefined();
      expect((await getStealView(thief, p1, steal))?.bag?.minutes).toBe(5);
      expect(await getStealView(thief, p1, short)).toMatchObject({ expired: true, bag: null });
      expect(await code(stealTake(thief, p1, { kind: "inventory", rowId: ROPE_ID }, short, die(20)))).toBe("409 stealUsed");
    });

    it("a long rest and the DM's reset clear it", async () => {
      await openedSince(1);
      await dmReleaseLongRest(dm, campaignId);
      expect((await restCharacter(thief, p1, "long", game, die(3))).ok).toBe(true);
      expect((await stored(thief)).stealing).toBeNull();

      await openedSince(6);
      await dmResetSteal(thief, dm, campaignId);
      expect((await stored(thief)).stealing).toBeNull();
      expect(await getStealView(thief, p1, steal)).toMatchObject({ state: null, expired: false, canTry: true });
    });

    it("a long rest names the try it gives back for a bag whose time ran out but was never written as spent, and not for a bag with time left", async () => {
      await openedSince(1);
      expect(await restCharacter(thief, dm, "long", game, die(3))).toMatchObject({ ok: true, stealReset: false });
      await openedSince(6);
      expect((await stored(thief)).stealing).toMatchObject({ done: false });
      expect(await restCharacter(thief, dm, "long", game, die(3))).toMatchObject({ ok: true, stealReset: true });
      expect((await stored(thief)).stealing).toBeNull();
      // A bag opened before the time limit (no openedAt) too.
      await setData(thief, { stealing: { targetId: target, opened: true, done: false } });
      expect(await restCharacter(thief, dm, "short", game, die(3))).toMatchObject({ ok: true, stealReset: false });
      expect(await restCharacter(thief, dm, "long", game, die(3))).toMatchObject({ ok: true, stealReset: true });
    });
  });

  it("a removal of a player during a roll does not deadlock", async () => {
    // removePlayer: the campaign FOR UPDATE, then an UPDATE of the player's
    // characters. The roll's log line references the campaign, so a roll
    // that locked the characters first would wait for the campaign while
    // the removal waits for the characters (40P01).
    const holder = await holdInTransaction((tx) => lockCampaign(tx, campaignId));
    const opening = code(stealOpen(thief, p1, target, steal, die(20)));
    await waitForRowLockWaiters(url, 1);
    await holder.tx.update(characters).set({ campaignId: null }).where(eq(characters.id, target));
    await holder.commit();
    expect(await opening).toBe("400 stealTargetInvalid");
    expect(await db.select().from(campaignThefts)).toEqual([]);
  });

  it("a target of another campaign is a 400 without waiting for its row", async () => {
    const holder = await holdInTransaction(async (tx) => {
      await tx.select({ id: characters.id }).from(characters).where(eq(characters.id, outsider)).for("update");
    });
    try {
      const answer = await Promise.race([code(stealOpen(thief, p1, outsider, steal, die(20))), new Promise<string>((r) => setTimeout(() => r("blocked"), 2000))]);
      expect(answer).toBe("400 stealTargetInvalid");
    } finally {
      await holder.commit();
    }
    expect((await getStealView(thief, p1, steal))?.state).toBeNull();
  });

  // A take names a pack row by its id alone, and every row the theft rewrites keeps its id.
  describe("pack rows with ids", () => {
    const ROPE = { name: "Rope", description: "Fifty feet", quantity: 3, id: "aaaaaaaaaaaa", future: 1 };
    const TORCH = { name: "Torch", description: "", quantity: 1, id: "bbbbbbbbbbbb" };
    const BREAD = { name: "Bread", description: "", quantity: 1, id: "cccccccccccc" };

    it("the bag names a row by its id and leaves out a row without one; it shows no description or count", async () => {
      await setData(target, { inventory: [ROPE, { name: "Chalk", description: "", quantity: 1, id: "nope" }] });
      const res = await stealOpen(thief, p1, target, steal, die(10));
      expect(res.view.bag?.items.filter((i) => i.kind === "inventory")).toEqual([
        { key: `i:${ROPE.id}`, kind: "inventory", name: "Rope", take: { kind: "inventory", rowId: ROPE.id } },
      ]);
      expect(JSON.stringify(res.view)).not.toMatch(/Fifty|quantity|future/);
    });

    it("a take of what the bag showed moves that row after the target's pack changed, and the log names it", async () => {
      await setData(thief, { inventory: [BREAD] });
      await setData(target, { inventory: [TORCH, ROPE] });
      const opened = await stealOpen(thief, p1, target, steal, die(10));
      const shown = opened.view.bag?.items.find((i) => i.name === "Rope");
      if (!shown) throw new Error("no Rope in the bag");
      // The thief's tab still shows that bag; the target then removed Torch, and added another Rope at the end.
      const other = { name: "Rope", description: "Fifty feet", quantity: 1, id: "dddddddddddd" };
      await setData(target, { inventory: [ROPE, other] });
      const res = await stealTake(thief, p1, shown.take, steal, die(15));
      expect(res).toMatchObject({ itemName: "Rope", carried: true });
      expect((await stored(target)).inventory).toEqual([other]);
      // The stolen row is a new row at the thief, with a fresh id, not the target's.
      const pack = (await stored(thief)).inventory as { id?: unknown }[];
      expect(pack).toEqual([BREAD, { name: "Rope", description: "Fifty feet", quantity: 3, id: ANY_ID }]);
      expect([ROPE.id, BREAD.id]).not.toContain(pack[1].id);
      expect((await getCampaignThefts(campaignId, dm))?.[0]).toMatchObject({ step: "take", itemName: "Rope" });
    });

    it("a row id the target does not have is 404 and costs no roll", async () => {
      await setData(target, { inventory: [ROPE, TORCH] });
      await stealOpen(thief, p1, target, steal, die(10));
      expect(await code(stealTake(thief, p1, { kind: "inventory", rowId: "dddddddddddd" }, steal, die(20)))).toBe("404 itemNotHeld");
      expect((await stored(target)).inventory).toEqual([ROPE, TORCH]);
      expect((await getStealView(thief, p1, steal))?.state).toMatchObject({ opened: true, done: false });
    });

    it("a take keeps the ids of the rows it does not move", async () => {
      await setData(target, { inventory: [ROPE, TORCH] });
      await stealOpen(thief, p1, target, steal, die(10));
      await stealTake(thief, p1, { kind: "inventory", rowId: TORCH.id }, steal, die(15));
      expect((await stored(target)).inventory).toEqual([ROPE]);
    });
  });

  // Starting gear stays while the target's race and class step is open
  // (startingGearLocked): it is not in the bag, a take that names it is
  // itemNotHeld without a roll, and once the step is locked it can be stolen.
  describe("starting gear", () => {
    const SWORD = { name: "Longsword", description: "", quantity: 1, id: "eeeeeeeeeeee", ref: { kind: "weapon", name: "Longsword" }, starting: true };
    const take = { kind: "inventory" as const, rowId: SWORD.id };

    it("is not in the bag and cannot be taken while the target's step is open; the try is not spent", async () => {
      await setData(target, { inventory: [SWORD] });
      const opened = await stealOpen(thief, p1, target, steal, die(10));
      expect(opened.view.bag?.items.some((i) => i.name === "Longsword")).toBe(false);
      expect(await code(stealTake(thief, p1, take, steal, die(20)))).toBe("404 itemNotHeld");
      expect((await stored(target)).inventory).toEqual([SWORD]);
      expect((await getStealView(thief, p1, steal))?.state).toMatchObject({ opened: true, done: false });
      expect((await db.select().from(campaignThefts)).filter((t) => t.step === "take")).toEqual([]);
    });

    it("can be stolen once the target's step is locked, and lands as a plain row", async () => {
      await setData(target, { inventory: [SWORD] });
      await db.update(characters).set({ raceClassLocked: true }).where(eq(characters.id, target));
      const opened = await stealOpen(thief, p1, target, steal, die(10));
      expect(opened.view.bag?.items.some((i) => i.name === "Longsword")).toBe(true);
      expect(await stealTake(thief, p1, take, steal, die(20))).toMatchObject({ itemName: "Longsword", carried: true });
      const { starting: _s, id: _id, ...plain } = SWORD;
      expect((await stored(thief)).inventory).toContainEqual({ ...plain, id: ANY_ID });
    });
  });

  // A free pick stays with the character that picked it: never in the bag,
  // and a take that names it is itemNotHeld without a roll, whatever the
  // target's step.
  describe("a free pick", () => {
    const FREE = { name: "Longsword", description: "", quantity: 1, id: "ffffffffffff", ref: { kind: "weapon", name: "Longsword" }, free: true };
    const take = { kind: "inventory" as const, rowId: FREE.id };

    for (const locked of [false, true]) {
      it(`is not in the bag and cannot be taken (target's step ${locked ? "locked" : "open"}); the try is not spent`, async () => {
        await setData(target, { inventory: [FREE] });
        await db.update(characters).set({ raceClassLocked: locked }).where(eq(characters.id, target));
        const opened = await stealOpen(thief, p1, target, steal, die(10));
        expect(opened.view.bag?.items.some((i) => i.name === "Longsword")).toBe(false);
        expect(await code(stealTake(thief, p1, take, steal, die(20)))).toBe("404 itemNotHeld");
        expect((await stored(target)).inventory).toEqual([FREE]);
        expect((await getStealView(thief, p1, steal))?.state).toMatchObject({ opened: true, done: false });
      });
    }
  });

  // An active quest item
  // can be stolen like anything else, with the same rolls and the same try.
  // It moves as a give of it would: into the thief's active quest items, and
  // the stash entry's holder follows.
  describe("quest items", () => {
    const holdersOf = async (stashId: number) => {
      const { listStash } = await import("./stash");
      return (await listStash(campaignId)).find((e) => e.id === stashId)?.holders.map((h) => h.characterId);
    };

    it("a take moves an active quest item to the thief's active quest items, the holder follows and the log names it", async () => {
      await setData(thief, { questItemsArchived: [{ name: "Old note", description: "" }] });
      expect(await holdersOf(map)).toEqual([target]);
      await stealOpen(thief, p1, target, steal, die(10));
      const res = await stealTake(thief, p1, { kind: "quest", name: "Map", stashId: map }, steal, die(15));
      expect(res).toMatchObject({ step: "take", itemName: "Map", carried: true, roll: { success: true }, view: { state: { done: true }, bag: null } });
      expect(await stored(target)).toMatchObject({ questItems: [], questItemsArchived: [{ name: "Letter", description: "Sealed", stashId: letter }] });
      expect(await stored(thief)).toMatchObject({
        questItems: [{ name: "Map", description: "Secret", stashId: map }],
        questItemsArchived: [{ name: "Old note", description: "" }],
      });
      expect(await holdersOf(map)).toEqual([thief]);
      expect((await getCampaignThefts(campaignId, dm))?.[0]).toMatchObject({ thief: "Tjuven", target: "Offret", step: "take", itemName: "Map", success: true, carried: true });
    });

    it("a failed take of a quest item moves nothing and spends the try", async () => {
      await setData(thief, { skills: { "Sleight of Hand": 30 } });
      await stealOpen(thief, p1, target, steal, die(10));
      const res = await stealTake(thief, p1, { kind: "quest", name: "Map", stashId: map }, steal, die(1));
      expect(res.roll.success).toBe(false);
      expect((await stored(target)).questItems).toEqual([{ name: "Map", description: "Secret", stashId: map }]);
      expect(await holdersOf(map)).toEqual([target]);
      expect((await getStealView(thief, p1, steal))?.state).toMatchObject({ done: true });
    });

    it("a stale reference or a wrong name is 404 and costs no roll", async () => {
      await stealOpen(thief, p1, target, steal, die(10));
      const before = (await getCampaignThefts(campaignId, dm))?.length;
      // A stash id the target does not hold, a name it does not hold, and a
      // quest item named as DM equipment.
      expect(await code(stealTake(thief, p1, { kind: "quest", name: "Map", stashId: blade }, steal, die(20)))).toBe("404 itemNotHeld");
      expect(await code(stealTake(thief, p1, { kind: "quest", name: "Compass" }, steal, die(20)))).toBe("404 itemNotHeld");
      expect(await code(stealTake(thief, p1, { kind: "equipment", name: "Map", stashId: map }, steal, die(20)))).toBe("404 itemNotHeld");
      // The bag showed the map, and the DM took it back before the take.
      await setData(target, { questItems: [] });
      expect(await code(stealTake(thief, p1, { kind: "quest", name: "Map", stashId: map }, steal, die(20)))).toBe("404 itemNotHeld");
      expect((await getStealView(thief, p1, steal))?.state).toEqual({ targetId: target, opened: true, done: false, openedAt: expect.any(String) });
      expect((await getCampaignThefts(campaignId, dm))?.length).toBe(before);
      expect((await stored(thief)).questItems).toBeUndefined();
    });

    it("an archived quest item cannot be taken, by its stash id or by its name", async () => {
      await stealOpen(thief, p1, target, steal, die(10));
      expect(await code(stealTake(thief, p1, { kind: "quest", name: "Letter", stashId: letter }, steal, die(20)))).toBe("404 itemNotHeld");
      expect(await code(stealTake(thief, p1, { kind: "quest", name: "Letter" }, steal, die(20)))).toBe("404 itemNotHeld");
      expect((await stored(target)).questItemsArchived).toEqual([{ name: "Letter", description: "Sealed", stashId: letter }]);
      expect(await holdersOf(letter)).toEqual([target]);
      expect((await getStealView(thief, p1, steal))?.state).toMatchObject({ opened: true, done: false });
    });

    it("takes the quest entry's lock first (LOCK ORDER): an edit of the entry in progress holds the take", async () => {
      await stealOpen(thief, p1, target, steal, die(10));
      const holder = await holdInTransaction(async (tx) => {
        await tx.select({ id: campaignItems.id }).from(campaignItems).where(eq(campaignItems.id, map)).for("update");
      });
      const taking = stealTake(thief, p1, { kind: "quest", name: "Map", stashId: map }, steal, die(15));
      try {
        await waitForRowLockWaiters(url, 1);
      } finally {
        await holder.commit();
      }
      expect(await taking).toMatchObject({ itemName: "Map", carried: true });
      expect(await holdersOf(map)).toEqual([thief]);
    });

    it("a thief who already holds the entry keeps theirs, and the target loses it", async () => {
      await setData(thief, { questItemsArchived: [{ name: "Map", description: "Secret", stashId: map }] });
      await stealOpen(thief, p1, target, steal, die(10));
      await stealTake(thief, p1, { kind: "quest", name: "Map", stashId: map }, steal, die(15));
      expect((await stored(target)).questItems).toEqual([]);
      expect(await stored(thief)).toMatchObject({ questItemsArchived: [{ name: "Map", description: "Secret", stashId: map }] });
      expect((await stored(thief)).questItems).toBeUndefined();
    });
  });

  // The log keeps the newest THEFT_LOG_KEEP rolls per campaign, and the
  // DM clears it; a failed roll its target has not seen stays either way.
  describe("the theft log's size and the DM's clear", () => {
    /** `n` old rolls against the target, oldest first; `unseen` of them, the oldest, failed rolls it has not seen. */
    const oldRolls = (n: number, unseen: number, campaign = campaignId) =>
      db.insert(campaignThefts).values(
        Array.from({ length: n }, (_, i) => ({
          campaignId: campaign,
          thiefId: thief,
          targetId: target,
          step: "open" as const,
          natural: 1,
          skill: 0,
          bonus: 0,
          total: 1,
          dc: 13,
          success: i >= unseen,
          targetSeenAt: null,
          createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)),
        })),
      );
    const count = async (campaign = campaignId) =>
      (await db.select({ id: campaignThefts.id }).from(campaignThefts).where(eq(campaignThefts.campaignId, campaign))).length;

    it("keeps the newest 50 rolls on every roll, and the failed rolls their targets have not seen", async () => {
      expect(THEFT_LOG_KEEP).toBe(50);
      await oldRolls(70, 3);
      await stealOpen(thief, p1, target, steal, die(20));
      // The new roll and the 49 newest old ones, and the 3 oldest unseen failures.
      expect(await count()).toBe(THEFT_LOG_KEEP + 3);
      const log = (await getCampaignThefts(campaignId, dm)) ?? [];
      expect(log).toHaveLength(THEFT_LOG_KEEP);
      expect(log[0]).toMatchObject({ step: "open", natural: 20, success: true });
      expect((await getStealView(target, p2, steal))?.noticed).toBe(3);
      // Seen, they go with the next trim.
      await markTheftTriesSeen(target, p2);
      await dmResetSteal(thief, dm, campaignId);
      await stealOpen(thief, p1, target, steal, die(20)).catch(() => undefined);
      expect(await count()).toBe(THEFT_LOG_KEEP);
    });

    it("lets the DM clear the log, keeping the failed rolls the target has not seen, and only that campaign's", async () => {
      const [{ id: other }] = await db.insert(campaigns).values({ userId: dm, name: "Third" }).returning({ id: campaigns.id });
      await oldRolls(10, 2);
      await oldRolls(4, 0, other);
      expect(await clearTheftLog(campaignId, p1)).toBeNull();
      expect(await clearTheftLog(campaignId, p2)).toBeNull();
      expect(await count()).toBe(10);
      expect(await clearTheftLog(campaignId, dm)).toEqual({ removed: 8, kept: 2 });
      expect(await count()).toBe(2);
      expect(await count(other)).toBe(4);
      expect((await getStealView(target, p2, steal))?.noticed).toBe(2);
      await markTheftTriesSeen(target, p2);
      expect(await clearTheftLog(campaignId, dm)).toEqual({ removed: 2, kept: 0 });
      expect(await getCampaignThefts(campaignId, dm)).toEqual([]);
    });
  });
});
