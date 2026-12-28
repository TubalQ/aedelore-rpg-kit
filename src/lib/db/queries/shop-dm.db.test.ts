import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// The custom shop against a real Postgres: what its state shows to whom, a
// purchase of a DM item (the stock taken, the item in the DM equipment list,
// the log line), every refusal writing nothing, the race for the last one,
// the table's CHECKs, the repair of held DM items in any open shop, and the
// DM's edit of an item's price, stock and tick. The game is the bundled seed
// (100 cp to the silver, 100 silver to the gold, repairPercent 50). Same
// setup as shop.db.test.ts.

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("the custom shop (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql, eq } = await import("drizzle-orm");
  const { users, campaigns, campaignPlayers, characters, campaignItems, campaignShopLog } = await import("@/lib/db/schema");
  const { getShopState, dmSetShop, shopAction, getShopLog, setStashShop } = await import("./shop");
  const { LOWEST } = await import("@/lib/db/test-shop-shelf");
  const { readCampaignChange } = await import("./campaign-live");
  const { CodedHttpError } = await import("@/lib/api/http-error");
  const { dmRepairSlot } = await import("@/lib/schemas/shop");

  let release: () => Promise<void> = async () => {};
  let dm: string;
  let p1: string;
  let p2: string;
  let p3: string;
  let stranger: string;
  let campaignId: number;
  let otherCampaign: number;
  let c1: number;
  let c2: number;
  let c3: number;
  let loner: number;
  let shield: number;
  let ring: number;
  let bare: number;
  let foreign: number;
  let soldOut: number;
  let quest: number;

  const SHIELD = { name: "Drakskölden", type: "shield", ac: 3, hp: 8, maxHp: 8, description: "Fjäll" };
  const RING = { name: "Ringen", type: "misc" };
  const GOLD = 10_000;
  const PURSE = { gold: 10, silver: 0, copper: 0 };

  const code = async (p: Promise<unknown>): Promise<string> => {
    try {
      await p;
    } catch (e) {
      if (e instanceof CodedHttpError) return `${e.status} ${e.code}`;
      throw e;
    }
    return "no error";
  };
  const stored = async (id: number) => (await db.select({ data: characters.data }).from(characters).where(eq(characters.id, id)))[0]?.data as Record<string, unknown>;
  const setData = (id: number, data: Record<string, unknown>) => db.update(characters).set({ data: sql`${characters.data} || ${JSON.stringify(data)}::jsonb` }).where(eq(characters.id, id));
  const stockOf = async (id: number) => (await db.select({ stock: campaignItems.shopStock }).from(campaignItems).where(eq(campaignItems.id, id)))[0]?.stock;
  const setStock = (id: number, stock: number) => db.update(campaignItems).set({ shopStock: stock }).where(eq(campaignItems.id, id));
  const logCount = async () => (await db.select({ id: campaignShopLog.id }).from(campaignShopLog)).length;
  const buy = (characterId: number, userId: string, stashId: number, expected = GOLD, name = "Drakskölden") =>
    shopAction(characterId, userId, { action: "buyDm", stashId, name, expected });
  const open = (size: "small" | "medium" | "large" | "custom") => dmSetShop(campaignId, dm, { action: "open", size }, LOWEST);
  const holders = async (stashId: number) => {
    const rows = await db.select({ id: characters.id, data: characters.data }).from(characters);
    return rows.filter((r) => ((r.data as { dmEquipment?: { stashId?: number }[] }).dmEquipment ?? []).some((e) => e.stashId === stashId)).map((r) => r.id);
  };
  const item = async (campaign: number, kind: "equipment" | "quest", data: Record<string, unknown>, shop: Partial<typeof campaignItems.$inferInsert> = {}) =>
    (await db.insert(campaignItems).values({ campaignId: campaign, kind, data, ...shop }).returning({ id: campaignItems.id }))[0].id;

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
    const [{ count }] = Array.from(await db.execute(sql`SELECT count(*)::int AS count FROM characters`)) as { count: number }[];
    if (count > 0) throw new Error("TEST_DATABASE_URL must point at an empty throwaway database");
  }, 600_000);

  const truncate = () => db.execute(sql`TRUNCATE users, campaigns, characters, campaign_players, campaign_items, campaign_shop_log, app_settings RESTART IDENTITY CASCADE`);

  beforeEach(async () => {
    await truncate();
    [{ id: dm }, { id: p1 }, { id: p2 }, { id: p3 }, { id: stranger }] = await db
      .insert(users)
      .values([{ name: "DM" }, { name: "P1" }, { name: "P2" }, { name: "P3" }, { name: "Stranger" }])
      .returning({ id: users.id });
    [{ id: campaignId }, { id: otherCampaign }] = await db.insert(campaigns).values([{ userId: dm, name: "Test" }, { userId: dm, name: "Annan" }]).returning({ id: campaigns.id });
    await db.insert(campaignPlayers).values([p1, p2, p3].map((userId) => ({ campaignId, userId })));
    [{ id: c1 }, { id: c2 }, { id: c3 }, { id: loner }] = await db
      .insert(characters)
      .values([
        { userId: p1, campaignId, name: "Ett", data: { ...PURSE, worthiness: 0 } },
        { userId: p2, campaignId, name: "Två", data: { ...PURSE, worthiness: 0 } },
        { userId: p3, campaignId, name: "Tre", data: { ...PURSE, worthiness: 0 } },
        { userId: p2, campaignId: null, name: "Ensam", data: { ...PURSE } },
      ])
      .returning({ id: characters.id });
    shield = await item(campaignId, "equipment", SHIELD, { shopPrice: "1 gp", shopStock: 3, shopIncluded: true });
    ring = await item(campaignId, "equipment", RING, { shopPrice: "5 sp", shopStock: 2 });
    bare = await item(campaignId, "equipment", { name: "Utan pris", type: "misc" });
    foreign = await item(otherCampaign, "equipment", { name: "Främling", type: "misc" }, { shopPrice: "1 gp", shopStock: 2, shopIncluded: true });
    soldOut = await item(campaignId, "equipment", { name: "Slut", type: "misc" }, { shopPrice: "2 cp", shopStock: 0, shopIncluded: true });
    quest = await item(campaignId, "quest", { name: "Brevet", description: "" });
  });

  afterAll(async () => {
    await truncate();
    await release();
  });

  it("shows the ticked items to the DM and the players while custom is open, and nothing to a stranger", async () => {
    const state = await open("custom");
    expect(state?.size).toBe("custom");
    expect(state?.items?.map((i) => [i.stashId, i.price, i.stock])).toEqual([
      [shield, "1 gp", 3],
      [soldOut, "2 cp", 0],
    ]);
    expect(state?.items?.[0].equipment).toMatchObject(SHIELD);
    expect((await getShopState(campaignId, p1))?.items?.map((i) => i.stashId)).toEqual([shield, soldOut]);
    expect(await getShopState(campaignId, stranger)).toBeNull();
    expect(await open("medium")).toMatchObject({ size: "medium" });
    expect(await getShopState(campaignId, p1)).toMatchObject({ size: "medium" });
    expect(await dmSetShop(campaignId, dm, { action: "close" }, LOWEST)).toEqual({ size: null });
  });

  it("gives a player the priced DM items their characters hold, ticked or not", async () => {
    await setData(c1, { dmEquipment: [{ ...RING, stashId: ring }, { name: "Utan pris", type: "misc", stashId: bare }, { name: "Främling", stashId: foreign }] });
    await open("small");
    expect(await getShopState(campaignId, p1)).toMatchObject({ size: "small", held: [{ stashId: ring, name: "Ringen", price: "5 sp", maxHp: null }] });
    expect(await getShopState(campaignId, p2)).not.toHaveProperty("held");
    await dmSetShop(campaignId, dm, { action: "close" }, LOWEST);
    expect(await getShopState(campaignId, p1)).toEqual({ size: null });
  });

  it("sells one: takes the price and one from the stock, puts the item under DM equipment and logs it", async () => {
    await open("custom");
    expect(await buy(c1, p1, shield)).toEqual({ spent: GOLD, purse: { gold: 9, silver: 0, copper: 0 } });
    const data = await stored(c1);
    expect(data.dmEquipment).toEqual([{ ...SHIELD, stashId: shield }]);
    expect(await stockOf(shield)).toBe(2);
    expect(await getShopLog(campaignId, dm)).toEqual([
      expect.objectContaining({ character: "Ett", action: "buy", kind: "equipment", itemName: "Drakskölden", quantity: 1, price: GOLD }),
    ]);
  });

  it("refuses what it does not sell, writing nothing", async () => {
    const before = await stored(c1);
    expect(await code(buy(c1, p1, shield))).toBe("409 shopClosed");
    await open("small");
    expect(await code(buy(c1, p1, shield))).toBe("409 shopItemUnavailable");
    await open("custom");
    expect(await code(buy(c1, p1, ring, 5_000, "Ringen"))).toBe("409 shopItemUnavailable");
    expect(await code(buy(c1, p1, foreign))).toBe("409 shopItemUnavailable");
    expect(await code(buy(c1, p1, 999_999, GOLD, "Borta"))).toBe("409 shopItemUnavailable");
    expect(await code(buy(c1, p1, soldOut, 2, "Slut"))).toBe("409 shopOutOfStock");
    expect(await code(buy(c1, p1, shield, GOLD - 1))).toBe("409 shopPriceChanged");
    expect(await code(shopAction(c1, p1, { action: "buy", kind: "weapon", name: "Club", quantity: 1, expected: 100 }))).toBe("409 shopItemUnavailable");
    expect(await code(buy(c1, stranger, shield))).toBe("404 notFound");
    expect(await code(buy(c1, p2, shield))).toBe("404 notFound");
    expect(await code(buy(loner, p2, shield))).toBe("409 shopNotInCampaign");
    await setData(c1, { gold: 0, silver: 99, copper: 99 });
    expect(await code(buy(c1, p1, shield))).toBe("409 shopTooPoor");
    await setData(c1, PURSE);
    await setData(c1, { dmEquipment: [{ ...SHIELD, stashId: shield }] });
    expect(await code(buy(c1, p1, shield))).toBe("409 shopAlreadyHeld");
    expect(await stored(c1)).toEqual({ ...before, dmEquipment: [{ ...SHIELD, stashId: shield }] });
    expect(await stockOf(shield)).toBe(3);
    expect(await logCount()).toBe(0);
  });

  it("refuses an item the DM unticked or deleted after the page showed it", async () => {
    await open("custom");
    await setStashShop(campaignId, shield, dm, { included: false });
    expect(await code(buy(c1, p1, shield))).toBe("409 shopItemUnavailable");
    await db.delete(campaignItems).where(eq(campaignItems.id, shield));
    const e = await buy(c1, p1, shield).catch((err: unknown) => err);
    expect(e).toBeInstanceOf(CodedHttpError);
    expect((e as InstanceType<typeof CodedHttpError>).params).toEqual({ item: "Drakskölden", itemSv: "Drakskölden" });
  });

  it("names a refused item only with the sent name, never an unoffered entry's stored name", async () => {
    const paramsOf = async (p: Promise<unknown>) => {
      const e = await p.catch((err: unknown) => err);
      expect(e).toBeInstanceOf(CodedHttpError);
      const coded = e as InstanceType<typeof CodedHttpError>;
      return { code: coded.code, params: coded.params, message: coded.message };
    };
    const secret = await item(campaignId, "equipment", { name: "Hemliga staven", type: "misc" }, { shopPrice: "1 gp", shopStock: 1 });
    await open("medium");
    const catalog = await paramsOf(buy(c1, p1, shield, GOLD, "x"));
    expect(catalog).toMatchObject({ code: "shopItemUnavailable", params: { item: "x", itemSv: "x" } });
    expect(catalog.message).not.toContain("Drakskölden");
    await open("custom");
    for (const id of [secret, ring, bare]) {
      const refused = await paramsOf(buy(c1, p1, id, GOLD, "x"));
      expect(refused).toMatchObject({ code: "shopItemUnavailable", params: { item: "x", itemSv: "x" } });
      expect(JSON.stringify(refused)).not.toMatch(/Hemliga staven|Ringen|Utan pris/);
    }
  });

  it("lets exactly one of two buyers have the last one", async () => {
    await open("custom");
    for (let round = 0; round < 5; round++) {
      await setStock(shield, 1);
      await setData(c1, { ...PURSE, dmEquipment: [] });
      await setData(c2, { ...PURSE, dmEquipment: [] });
      await db.delete(campaignShopLog);
      const results = await Promise.allSettled([buy(c1, p1, shield), buy(c2, p2, shield)]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const lost = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
      expect(lost.reason).toBeInstanceOf(CodedHttpError);
      expect((lost.reason as InstanceType<typeof CodedHttpError>).code).toBe("shopOutOfStock");
      expect(await stockOf(shield)).toBe(0);
      expect(await logCount()).toBe(1);
      expect(await holders(shield)).toHaveLength(1);
    }
  });

  it("sells two of a stock of two to three buyers, and one to a character that buys twice at once", async () => {
    await open("custom");
    await setStock(shield, 2);
    const three = await Promise.allSettled([buy(c1, p1, shield), buy(c2, p2, shield), buy(c3, p3, shield)]);
    expect(three.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    expect(await stockOf(shield)).toBe(0);
    expect(await holders(shield)).toHaveLength(2);

    await setStock(shield, 5);
    await setData(c1, { ...PURSE, dmEquipment: [] });
    const twice = await Promise.allSettled([buy(c1, p1, shield), buy(c1, p1, shield)]);
    expect(twice.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const lost = twice.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect((lost.reason as InstanceType<typeof CodedHttpError>).code).toBe("shopAlreadyHeld");
    expect(await stockOf(shield)).toBe(4);
  });

  it("keeps the stock 0 to 999 and the tick to priced equipment in the table itself", async () => {
    await expect(setStock(shield, -1)).rejects.toThrow();
    await expect(setStock(shield, 1000)).rejects.toThrow();
    await expect(db.update(campaignItems).set({ shopIncluded: true }).where(eq(campaignItems.id, bare))).rejects.toThrow();
    await expect(db.update(campaignItems).set({ shopPrice: "1 gp", shopIncluded: true }).where(eq(campaignItems.id, quest))).rejects.toThrow();
    await expect(db.update(campaignItems).set({ shopPrice: "x".repeat(41) }).where(eq(campaignItems.id, ring))).rejects.toThrow();
  });

  it("repairs a worn and an unworn DM item priced in the stash, in any open shop, ticked or not", async () => {
    const helmet = await item(campaignId, "equipment", { name: "Hjälmen", type: "armor", bodypart: "head", maxHp: 4 }, { shopPrice: "2 gp" });
    await setData(c1, {
      equippedShield: { name: "Drakskölden (DM)", ac: 3, hp: 2, maxHp: 8, damage: "", disadvantage: null, stashId: shield },
      dmEquipment: [
        { ...SHIELD, stashId: shield, future: 1 },
        { name: "Utan pris", type: "armor", hp: 1, maxHp: 4, stashId: bare },
        { name: "Hjälmen", type: "armor", bodypart: "head", hp: 2, stashId: helmet },
      ],
    });
    await open("small");
    // The shield: 1 gp × 6 / 8 × 50 % = 3,750 cp. The helmet (not ticked): 2 gp × 2 / 4 × 50 % = 5,000 cp.
    expect(await code(shopAction(c1, p1, { action: "repair", slots: [dmRepairSlot(bare)], expected: 0 }))).toBe("409 shopNothingToRepair");
    expect(await code(shopAction(c1, p1, { action: "repair", slots: ["shield"], expected: 3_750 }))).toBe("409 shopNothingToRepair");
    expect(await shopAction(c1, p1, { action: "repair", slots: [dmRepairSlot(shield), dmRepairSlot(helmet)], expected: 8_750 })).toEqual({
      spent: 8_750,
      purse: { gold: 9, silver: 12, copper: 50 },
    });
    const data = await stored(c1);
    expect(data.equippedShield).toMatchObject({ hp: 8, maxHp: 8, stashId: shield });
    expect(data.dmEquipment).toEqual([
      { ...SHIELD, stashId: shield, future: 1, hp: 8 },
      { name: "Utan pris", type: "armor", hp: 1, maxHp: 4, stashId: bare },
      { name: "Hjälmen", type: "armor", bodypart: "head", hp: 4, stashId: helmet },
    ]);
    const log = (await getShopLog(campaignId, dm)) ?? [];
    expect(log.map((l) => [l.action, l.kind, l.itemName, l.price]).sort()).toEqual([
      ["repair", "equipment", "Drakskölden", 3_750],
      ["repair", "equipment", "Hjälmen", 5_000],
    ]);
    expect(await code(shopAction(c1, p1, { action: "repair", slots: [dmRepairSlot(shield)], expected: 0 }))).toBe("409 shopNothingToRepair");
  });

  it("repairs a held row without its own HP from the stash entry's HP, the HP the sheet shows", async () => {
    const helmet = await item(campaignId, "equipment", { name: "Hjälmen", type: "armor", bodypart: "head", hp: 4, maxHp: 10 }, { shopPrice: "1 gp" });
    await setData(c1, { dmEquipment: [{ name: "Hjälmen", type: "armor", bodypart: "head", stashId: helmet }] });
    await open("small");
    expect((await getShopState(campaignId, p1))?.held).toEqual([{ stashId: helmet, name: "Hjälmen", price: "1 gp", maxHp: 10, hp: 4 }]);
    // 1 gp × 6 lost / 10 × 50 %: 3,000 cp.
    expect(await shopAction(c1, p1, { action: "repair", slots: [dmRepairSlot(helmet)], expected: 3_000 })).toMatchObject({ spent: 3_000 });
    expect((await stored(c1)).dmEquipment).toEqual([{ name: "Hjälmen", type: "armor", bodypart: "head", stashId: helmet, hp: 10 }]);
    expect(await code(shopAction(c1, p1, { action: "repair", slots: [dmRepairSlot(helmet)], expected: 0 }))).toBe("409 shopNothingToRepair");
  });

  it("lets only the DM set an item's price, stock and tick, while the shop is open, without undoing a purchase", async () => {
    await open("custom");
    expect(await setStashShop(campaignId, ring, p1, { stock: 5 })).toBeNull();
    expect(await setStashShop(campaignId, ring, stranger, { stock: 5 })).toBeNull();
    expect(await setStashShop(otherCampaign, ring, dm, { stock: 5 })).toBeNull();
    expect(await setStashShop(campaignId, quest, dm, { stock: 5 })).toBeNull();
    expect(await code(setStashShop(campaignId, bare, dm, { included: true }))).toBe("400 shopNeedsPrice");
    expect(await code(setStashShop(campaignId, ring, dm, { price: "abc" }))).toBe("400 shopPriceInvalid");
    expect(await code(setStashShop(campaignId, ring, dm, { price: "0 gp" }))).toBe("400 shopPriceInvalid");
    expect(await code(setStashShop(campaignId, shield, dm, { price: null }))).toBe("400 shopNeedsPrice");
    expect(await setStashShop(campaignId, ring, dm, { included: true, stock: 4 })).toEqual({ price: "5 sp", stock: 4, included: true });
    expect(await setStashShop(campaignId, shield, dm, { price: null, included: false })).toEqual({ price: null, stock: 3, included: false });
    await setStashShop(campaignId, shield, dm, { price: "1 gp", included: true });
    await buy(c1, p1, shield);
    expect(await setStashShop(campaignId, shield, dm, { price: "2 gp" })).toEqual({ price: "2 gp", stock: 2, included: true });
    expect((await getShopState(campaignId, p2))?.items?.find((i) => i.stashId === shield)).toMatchObject({ price: "2 gp", stock: 2 });
  });

  it("changes the stash's live version when a purchase takes from the stock", async () => {
    await open("custom");
    const before = await readCampaignChange(campaignId, "campaign_items", null);
    await buy(c1, p1, shield);
    const after = await readCampaignChange(campaignId, "campaign_items", null);
    expect(after.version).not.toBe(before.version);
  });
});
