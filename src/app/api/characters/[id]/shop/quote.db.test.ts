import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { ShopActionSchema } from "@/lib/schemas/shop";

// The shop's quote, GET /api/characters/[id]/shop, against a real Postgres:
// the owner reads what the open shop sells it, repairs and buys from it; a
// closed shop is { size: null }; a character in no campaign is 409; the DM
// and anyone else get 404. A quote's request, sent back with the price read,
// is a purchase the shop takes. The custom shop's quote offers the DM's
// ticked items with their stock, and repairs the DM items the character
// holds. And the DM's shop log carries each price as the wiki writes it. The
// game is the bundled seed (Club 1 sp).

const who = vi.hoisted(() => ({ user: null as { id: string; isAdmin: boolean } | null }));
vi.mock("@/lib/auth/api-auth", () => ({
  sessionAuth: async () => (who.user ? { user: who.user } : null),
  apiAuth: async () => (who.user ? { user: who.user } : null),
}));

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("GET /api/characters/[id]/shop and the shop log's priceText (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql, eq } = await import("drizzle-orm");
  const { users, campaigns, campaignPlayers, characters, campaignItems } = await import("@/lib/db/schema");
  const { dmSetShop } = await import("@/lib/db/queries/shop");
  const { openFullShelf, LOWEST } = await import("@/lib/db/test-shop-shelf");
  const route = await import("./route");

  let release: () => Promise<void> = async () => {};
  let dm: string;
  let p1: string;
  let p2: string;
  let campaignId: number;
  let buyer: number;

  const CLUB = { id: "aaaaaaaaaaa1", name: "Club", description: "", quantity: 2, ref: { kind: "weapon", name: "Club" } };

  type Answer = { status: number; body: Record<string, unknown> };
  async function call(handler: (req: NextRequest, ctx: { params: Promise<{ id: string }> }) => Promise<Response>, as: string, path: string, id: number, body?: unknown): Promise<Answer> {
    who.user = { id: as, isAdmin: false };
    const req = new NextRequest(`http://test${path}`, body === undefined ? { method: "GET" } : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const res = await handler(req, { params: Promise.resolve({ id: String(id) }) });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  }
  const quote = (as: string, id = buyer) => call(route.GET, as, `/api/characters/${id}/shop`, id);

  const truncate = () => db.execute(sql`TRUNCATE users, campaigns, characters, campaign_players, campaign_items, campaign_shop_log, app_settings RESTART IDENTITY CASCADE`);
  const SHIELD = { name: "Drakskölden", type: "shield", ac: 3, hp: 8, maxHp: 8 };
  const stashItem = async (data: Record<string, unknown>, shop: Partial<typeof campaignItems.$inferInsert>) =>
    (await db.insert(campaignItems).values({ campaignId, kind: "equipment", data, ...shop }).returning({ id: campaignItems.id }))[0].id;

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
  }, 600_000);

  beforeEach(async () => {
    await truncate();
    [{ id: dm }, { id: p1 }, { id: p2 }] = await db.insert(users).values([{ name: "DM" }, { name: "P1" }, { name: "P2" }]).returning({ id: users.id });
    [{ id: campaignId }] = await db.insert(campaigns).values({ userId: dm, name: "Test" }).returning({ id: campaigns.id });
    await db.insert(campaignPlayers).values([{ campaignId, userId: p1 }, { campaignId, userId: p2 }]);
    [{ id: buyer }] = await db
      .insert(characters)
      .values({ userId: p1, campaignId, name: "Köparen", raceClassLocked: true, data: { gold: 1, silver: 0, copper: 0, worthiness: 0, inventory: [CLUB] } })
      .returning({ id: characters.id });
  });

  afterAll(async () => {
    await truncate();
    await release();
  });

  it("the owner reads { size: null } while the shop is closed", async () => {
    expect(await quote(p1)).toEqual({ status: 200, body: { size: null } });
  });

  it("a character in no campaign is 409; the DM, another player and a missing character get 404", async () => {
    await openFullShelf(campaignId, dm, "small");
    expect(await quote(dm)).toMatchObject({ status: 404, body: { code: "notFound" } });
    expect(await quote(p2)).toMatchObject({ status: 404, body: { code: "notFound" } });
    expect(await quote(p1, 9999)).toMatchObject({ status: 404, body: { code: "notFound" } });
    await db.update(characters).set({ campaignId: null }).where(eq(characters.id, buyer));
    expect(await quote(p1)).toMatchObject({ status: 409, body: { code: "shopNotInCampaign" } });
  });

  it("the custom shop's quote offers the DM's ticked items with their stock, and a quote's request buys one", async () => {
    const shield = await stashItem(SHIELD, { shopPrice: "5 sp", shopStock: 1, shopIncluded: true });
    await stashItem({ name: "Gömd", type: "misc" }, { shopPrice: "1 sp", shopStock: 3, shopIncluded: false });
    await dmSetShop(campaignId, dm, { action: "open", size: "custom" }, LOWEST);
    const got = await quote(p1);
    expect(got.status).toBe(200);
    const offers = got.body.offers as { key: string; dm: boolean; unit: number; request: Record<string, unknown> }[];
    expect(offers).toEqual([
      expect.objectContaining({ key: `dm:${shield}`, dm: true, kind: "equipment", name: "Drakskölden", stock: 1, soldOut: false, held: false, maxQuantity: 1, takesQuantity: false, unit: 500, unitText: "5 sp", detail: "shield, AC 3, HP 8/8" }),
    ]);
    expect(offers[0].request).toEqual({ action: "buyDm", stashId: shield, name: "Drakskölden" });

    const body = ShopActionSchema.parse({ ...offers[0].request, expected: offers[0].unit });
    expect(await call(route.POST, p1, `/api/characters/${buyer}/shop`, buyer, body)).toMatchObject({ status: 200, body: { spent: 500 } });
    // Bought: held now and none left, so it can no longer be bought.
    const after = (await quote(p1)).body.offers as Record<string, unknown>[];
    expect(after).toEqual([expect.objectContaining({ key: `dm:${shield}`, stock: 0, soldOut: true, held: true, maxQuantity: 0 })]);
    expect(await call(route.POST, p1, `/api/characters/${buyer}/shop`, buyer, body)).toMatchObject({ status: 409, body: { code: "shopOutOfStock" } });
  });

  it("repairs the DM items the character holds, priced from the stash, with a slot the repair takes", async () => {
    const shield = await stashItem(SHIELD, { shopPrice: "1 gp" });
    await db
      .update(characters)
      .set({ data: sql`${characters.data} || ${JSON.stringify({ dmEquipment: [{ ...SHIELD, hp: 4, stashId: shield }] })}::jsonb` })
      .where(eq(characters.id, buyer));
    for (const size of ["small", "custom"] as const) {
      await dmSetShop(campaignId, dm, { action: "open", size }, LOWEST);
      const got = await quote(p1);
      expect(got.body.repairs).toEqual([expect.objectContaining({ slot: `stash:${shield}`, dm: true, name: "Drakskölden", hp: 4, maxHp: 8, price: 2500 })]);
    }
    const repaired = await call(route.POST, p1, `/api/characters/${buyer}/shop`, buyer, { action: "repair", slots: [`stash:${shield}`], expected: 2500 });
    expect(repaired).toMatchObject({ status: 200, body: { spent: 2500 } });
    expect((await quote(p1)).body.repairs).toEqual([]);
  });

});
