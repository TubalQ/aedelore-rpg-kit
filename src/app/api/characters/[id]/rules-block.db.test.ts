import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// The rules block on the character routes: a save outside the block is refused with the field
// named (the owner's and the DM's alike), a new character starts with the
// block's willpower and the larger food die, in a campaign only its DM
// changes Worthiness, and spending XP stops at the block's cap.

const who = vi.hoisted(() => ({ user: null as { id: string; isAdmin: boolean } | null }));
vi.mock("@/lib/auth/api-auth", () => ({
  sessionAuth: async () => (who.user ? { user: who.user } : null),
  apiAuth: async () => (who.user ? { user: who.user } : null),
}));

const url = process.env.TEST_DATABASE_URL;

type Handler = (req: NextRequest, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;

describe.skipIf(!url)("the rules block on character writes (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { eq, sql } = await import("drizzle-orm");
  const { users, campaigns, campaignPlayers, characters, systemData } = await import("@/lib/db/schema");
  const { invalidateSystemDataCache } = await import("@/lib/db/queries/system-data");
  const characterRoute = await import("./route");
  const xpRoute = await import("./xp/route");
  const createRoute = await import("@/app/api/characters/route");
  const controlRoute = await import("@/app/api/campaigns/[id]/characters/control/route");
  const { activeSystem } = await import("@/systems");

  let release: () => Promise<void> = async () => {};
  let dm: string;
  let player: string;
  let campaignId: number;

  async function send(as: string, handler: Handler, path: string, id: number, body: unknown, method = "POST") {
    who.user = { id: as, isAdmin: false };
    const req = new NextRequest(`http://test${path}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const res = await handler(req, { params: Promise.resolve({ id: String(id) }) });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  }
  const put = (as: string, id: number, body: unknown) => send(as, characterRoute.PUT, `/api/characters/${id}`, id, body, "PUT");
  const stored = async (id: number) =>
    (await db.select({ data: characters.data }).from(characters).where(eq(characters.id, id)))[0].data as Record<string, unknown>;
  const character = async (userId: string, data: Record<string, unknown>, inCampaign: boolean) =>
    (
      await db
        .insert(characters)
        .values({ userId, name: `C${Math.random()}`, campaignId: inCampaign ? campaignId : null, data })
        .returning({ id: characters.id })
    )[0].id;

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
  }, 600_000);

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions, system_data RESTART IDENTITY CASCADE`);
    invalidateSystemDataCache();
    [{ id: dm }] = await db.insert(users).values({ name: "DM" }).returning({ id: users.id });
    [{ id: player }] = await db.insert(users).values({ name: "Player" }).returning({ id: users.id });
    [{ id: campaignId }] = await db.insert(campaigns).values({ userId: dm, name: "C" }).returning({ id: campaigns.id });
    await db.insert(campaignPlayers).values({ campaignId, userId: player });
  });

  afterAll(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions, system_data RESTART IDENTITY CASCADE`);
    invalidateSystemDataCache();
    await release();
  });

  it("refuses a value outside the block with the field named, from the owner and the DM, and stores nothing", async () => {
    const id = await character(player, { willpower: 2, food: 6, gold: 5 }, true);
    const weapon = { name: "Dagger", damage: "1D4", bonus: "+0", range: "1", break: 0 };
    for (const [data, code, field] of [
      [{ willpower: 4 }, "valueOutOfRange", "willpower"],
      [{ bleed: 7 }, "valueOutOfRange", "bleed"],
      [{ weakened: 7 }, "valueOutOfRange", "weakened"],
      [{ gold: 10000 }, "valueOutOfRange", "gold"],
      [{ food: 7 }, "valueNotAllowed", "food"],
      [{ equippedWeapons: [weapon, weapon, weapon, weapon] }, "tooManyWeapons", "equippedWeapons"],
    ] as const) {
      for (const as of [player, dm]) {
        const res = await put(as, id, { data: { ...data, background: "kept out" } });
        expect(res.status, field).toBe(400);
        expect(res.body).toMatchObject({ code, params: { field } });
      }
    }
    expect(await stored(id)).toEqual({ willpower: 2, food: 6, gold: 5 });

    const ok = await put(player, id, { data: { willpower: 3, bleed: 6, weakened: 6, gold: 9999, food: 10, equippedWeapons: [weapon, weapon, weapon] } });
    expect(ok.status).toBe(200);
    expect(await stored(id)).toMatchObject({ willpower: 3, bleed: 6, weakened: 6, gold: 9999, food: 10 });
  });

  it("reads the block as an admin saved it, and a stored value outside it still reads and other fields still save", async () => {
    await db.insert(systemData).values({ system: activeSystem.id, kind: "rules", data: { ...activeSystem.rules, gold: { max: 100 } } });
    invalidateSystemDataCache();
    const id = await character(player, { gold: 500 }, false);
    expect((await put(player, id, { data: { gold: 101 } })).body).toMatchObject({ code: "valueOutOfRange", params: { field: "gold", max: 100 } });
    expect((await put(player, id, { data: { gold: 100 } })).status).toBe(200);

    const over = await character(player, { gold: 500 }, false);
    const read = await send(player, characterRoute.GET, `/api/characters/${over}`, over, undefined, "GET");
    expect((read.body.data as Record<string, unknown>).gold).toBe(500);
    expect((await put(player, over, { data: { hp: 3 } })).status).toBe(200);
  });

  it("in a campaign only its DM changes Worthiness; outside one the owner does", async () => {
    const inCampaign = await character(player, { worthiness: 2 }, true);
    const refused = await put(player, inCampaign, { data: { worthiness: 3, hp: 4 } });
    expect(refused.status).toBe(400);
    expect(refused.body).toMatchObject({ code: "worthinessDmOnly", params: { field: "worthiness" } });
    expect(await stored(inCampaign)).toEqual({ worthiness: 2 });
    // The value it has is no change.
    expect((await put(player, inCampaign, { data: { worthiness: 2, hp: 4 } })).status).toBe(200);
    expect((await put(dm, inCampaign, { data: { worthiness: -3 } })).status).toBe(200);
    expect(await stored(inCampaign)).toMatchObject({ worthiness: -3, hp: 4 });

    // The DM's own character in the DM's own campaign.
    const own = await character(dm, { worthiness: 1 }, true);
    expect((await put(dm, own, { data: { worthiness: 5 } })).status).toBe(200);

    const outside = await character(player, { worthiness: 2 }, false);
    expect((await put(player, outside, { data: { worthiness: 7 } })).status).toBe(200);

    // A campaign in the trash holds no characters: the owner has it back.
    await db.update(campaigns).set({ deletedAt: new Date() }).where(eq(campaigns.id, campaignId));
    expect((await put(player, inCampaign, { data: { worthiness: 1 } })).status).toBe(200);
  });

  it("refuses HP or arcana above its max with the field named, from the owner and the DM, and stores nothing", async () => {
    const id = await character(player, { hp: 10, maxHp: 16, arcana: 3, maxArcana: 20 }, true);
    for (const [data, field, max] of [
      [{ hp: 25 }, "hp", 16],
      [{ arcana: 21 }, "arcana", 20],
      [{ hp: 20, maxHp: 18 }, "hp", 18],
    ] as const) {
      for (const as of [player, dm]) {
        const res = await put(as, id, { data: { ...data, background: "kept out" } });
        expect(res.status, field).toBe(400);
        expect(res.body).toMatchObject({ code: "valueAboveMax", params: { field, max } });
      }
    }
    expect(await stored(id)).toEqual({ hp: 10, maxHp: 16, arcana: 3, maxArcana: 20 });

    expect((await put(player, id, { data: { hp: 16, arcana: 20 } })).status).toBe(200);
    expect((await put(dm, id, { data: { hp: 4 } })).status).toBe(200);
    // A save that raises the max with the value goes through.
    expect((await put(player, id, { data: { hp: 18, maxHp: 18 } })).status).toBe(200);
    expect(await stored(id)).toMatchObject({ hp: 18, maxHp: 18, arcana: 20 });
  });

  it("lets a transform and its revert write HP with the max they set, and a value stored above its max step down", async () => {
    const id = await character(player, { hp: 10, maxHp: 16 }, false);
    const transform = { active: "Bear", charges: 1, maxCharges: 2, originalData: { hp: 10, maxHp: 16, equippedWeapons: [] } };
    expect((await put(player, id, { data: { transformState: transform, hp: 30, maxHp: 30, equippedWeapons: [] } })).status).toBe(200);
    expect((await put(player, id, { data: { hp: 28 } })).status).toBe(200);
    const reverted = { active: null, charges: 1, maxCharges: 2, originalData: {} };
    expect((await put(player, id, { data: { transformState: reverted, hp: 10, maxHp: 16, equippedWeapons: [] } })).status).toBe(200);
    expect(await stored(id)).toMatchObject({ hp: 10, maxHp: 16, transformState: reverted });

    // Stored above its max before this check: a step down saves, a step up does not.
    const over = await character(player, { hp: 25, maxHp: 16 }, false);
    expect((await put(player, over, { data: { hp: 24 } })).status).toBe(200);
    expect((await put(player, over, { data: { hp: 25 } })).body).toMatchObject({ code: "valueAboveMax", params: { field: "hp", max: 16 } });
    // No max yet (0): any HP saves.
    const fresh = await character(player, { hp: 0, maxHp: 0 }, false);
    expect((await put(player, fresh, { data: { hp: 25 } })).status).toBe(200);
  });

  it("refuses a max lowered below the stored value, naming the max, from the owner and the DM", async () => {
    const id = await character(player, { hp: 16, maxHp: 16, arcana: 5, maxArcana: 10 }, true);
    for (const as of [player, dm]) {
      const hp = await put(as, id, { data: { maxHp: 10 } });
      expect(hp.status).toBe(400);
      expect(hp.body).toMatchObject({ code: "maxBelowValue", params: { field: "maxHp", min: 16, valueField: "hp" } });
      expect((await put(as, id, { data: { maxArcana: 2 } })).body).toMatchObject({ code: "maxBelowValue", params: { field: "maxArcana", min: 5 } });
    }
    expect(await stored(id)).toEqual({ hp: 16, maxHp: 16, arcana: 5, maxArcana: 10 });
    // Lowered together with the value it holds, the max goes through.
    expect((await put(player, id, { data: { hp: 10, maxHp: 10 } })).status).toBe(200);
    expect(await stored(id)).toMatchObject({ hp: 10, maxHp: 10 });

    // No max (0) lets HP past the old one, but a max set again below it is refused.
    const noMax = await character(player, { hp: 16, maxHp: 16 }, false);
    expect((await put(player, noMax, { data: { maxHp: 0, hp: 25 } })).status).toBe(200);
    expect((await put(player, noMax, { data: { maxHp: 16 } })).body).toMatchObject({ code: "maxBelowValue", params: { field: "maxHp", min: 25 } });
    expect(await stored(noMax)).toEqual({ hp: 25, maxHp: 0 });
  });

  it("writes a revert to HP saved above its max as one save, HP at the restored max", async () => {
    const id = await character(player, { hp: 10, maxHp: 10, transformState: { active: "Bear", charges: 1, maxCharges: 2, originalData: { hp: 25, maxHp: 16 } } }, false);
    const reverted = { active: null, charges: 1, maxCharges: 2, originalData: {} };
    const res = await put(player, id, { data: { transformState: reverted, hp: 25, maxHp: 16, equippedWeapons: [] } });
    expect(res.status).toBe(200);
    expect(await stored(id)).toMatchObject({ hp: 16, maxHp: 16, transformState: reverted, equippedWeapons: [] });
  });

  it("refuses a new character with HP above the max it is given", async () => {
    who.user = { id: player, isAdmin: false };
    const req = new NextRequest("http://test/api/characters", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Over", data: { hp: 25, maxHp: 16 } }),
    });
    const res = await createRoute.POST(req, undefined);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "valueAboveMax", params: { field: "hp", max: 16 } });
  });

  it("tells the sheet who runs the campaign", async () => {
    const id = await character(player, {}, true);
    const asPlayer = await send(player, characterRoute.GET, `/api/characters/${id}`, id, undefined, "GET");
    const asDm = await send(dm, characterRoute.GET, `/api/characters/${id}`, id, undefined, "GET");
    expect(asPlayer.body).toMatchObject({ viewerIsDm: false, viewerRunsCampaign: false });
    expect(asDm.body).toMatchObject({ viewerIsDm: true, viewerRunsCampaign: true });
  });

  it("a new character starts with the block's willpower and the larger food die", async () => {
    who.user = { id: player, isAdmin: false };
    const create = async (body: unknown) => {
      const req = new NextRequest("http://test/api/characters", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const res = await createRoute.POST(req, undefined);
      return { status: res.status, body: (await res.json()) as Record<string, unknown> };
    };
    const plain = await create({ name: "Ada" });
    expect(plain.status).toBe(201);
    expect(await stored(plain.body.id as number)).toMatchObject({ willpower: 3, food: 0 });

    const refused = await create({ name: "Cid", data: { willpower: 9 } });
    expect(refused.body).toMatchObject({ code: "valueOutOfRange", params: { field: "willpower" } });
  });

  it("spending XP stops at the block's cap per field; the DM's changes have none", async () => {
    const [{ id }] = await db
      .insert(characters)
      .values({ userId: player, name: "Xp", campaignId, xp: 100, data: { attributes: { Strength: 9 }, skills: { Luck: 10 } } })
      .returning({ id: characters.id });
    const spend = (body: unknown) => send(player, xpRoute.POST, `/api/characters/${id}/xp`, id, body);

    const over = await spend({ attributes: { Strength: 2 } });
    expect(over.status).toBe(400);
    expect(over.body).toMatchObject({ code: "xpFieldCap", params: { field: "Strength", max: 10 } });
    expect((await spend({ skills: { Luck: 1 } })).body).toMatchObject({ code: "xpFieldCap", params: { field: "Luck" } });
    expect(await stored(id)).toEqual({ attributes: { Strength: 9 }, skills: { Luck: 10 } });

    expect((await spend({ attributes: { Strength: 1 } })).status).toBe(200);
    expect((await stored(id)).attributes).toEqual({ Strength: 10 });

    const dmRaise = await send(dm, controlRoute.POST, `/api/campaigns/${campaignId}/characters/control`, campaignId, {
      action: "adjustStats",
      characterId: id,
      attributes: { Strength: 3 },
    });
    expect(dmRaise.status).toBe(200);
    expect((await stored(id)).attributes).toEqual({ Strength: 13 });
    expect((await spend({ attributes: { Strength: 1 } })).body).toMatchObject({ code: "xpFieldCap" });
  });
});
