import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// A held copy of DM equipment in a sheet save, against a real
// Postgres: a PUT of the owner or the campaign's DM never raises the HP of
// a worn copy, or of the DM equipment row it was given as, above the max the
// sheet shows for it, and never changes that max. In a campaign the max is
// the stash entry's (heldDmEquipment, as dmUpdateEquipmentHp caps it);
// without an entry, the held row's; without a held row, the stored copy's.
// As base gear (capGearHp), the HP is held at the max and the save goes
// through.

const who = vi.hoisted(() => ({ user: null as { id: string; isAdmin: boolean } | null }));
vi.mock("@/lib/auth/api-auth", () => ({
  sessionAuth: async () => (who.user ? { user: who.user } : null),
  apiAuth: async () => (who.user ? { user: who.user } : null),
}));

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("the HP of held DM equipment in a sheet save (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { eq, sql } = await import("drizzle-orm");
  const { users, campaigns, campaignPlayers, campaignItems, characters } = await import("@/lib/db/schema");
  const { activateLiveSystem } = await import("@/systems/load");
  const { CharacterDataSchema } = await import("@/lib/schemas/character");
  const { PUT } = await import("./route");

  let release: () => Promise<void> = async () => {};
  let dm: string;
  let player: string;
  let campaignId: number;
  let pavis: number;
  let helm: number;

  type Data = ReturnType<typeof CharacterDataSchema.parse>;
  type Body = { data: Data };
  const stored = async (id: number): Promise<Data> =>
    CharacterDataSchema.parse((await db.select({ data: characters.data }).from(characters).where(eq(characters.id, id)))[0].data);

  async function put(as: string, id: number, data: Record<string, unknown>): Promise<{ status: number; body: Body }> {
    who.user = { id: as, isAdmin: false };
    const req = new NextRequest(`http://test/api/characters/${id}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ data }),
    });
    const res = await PUT(req, { params: Promise.resolve({ id: String(id) }) });
    return { status: res.status, body: (await res.json()) as Body };
  }

  // The DM gave the pieces when the entries said 6, then set them to 10 in
  // the stash: the rows still hold the old copy.
  const shieldRow = () => ({ name: "Pavis", type: "shield", stashId: pavis, hp: 6, maxHp: 6, ac: 1 });
  const helmRow = () => ({ name: "Hjälm", type: "armor", bodypart: "head", stashId: helm, hp: 6, maxHp: 6, ac: 1 });
  const shieldCopy = (hp: number, maxHp: number) => ({ name: "Pavis (DM)", ac: 1, hp, maxHp, damage: "1d6", disadvantage: null, stashId: pavis });
  const helmCopy = (hp: number, maxHp: number) => ({ name: "Hjälm (DM)", bodypart: "head", ac: 1, hp, maxHp, disadvantage: null, stashId: helm });

  async function arvid(data: Record<string, unknown>, inCampaign = true): Promise<number> {
    const [{ id }] = await db
      .insert(characters)
      .values({ userId: player, campaignId: inCampaign ? campaignId : null, name: "Arvid", data })
      .returning({ id: characters.id });
    return id;
  }

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
    await activateLiveSystem();
  }, 600_000);

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions RESTART IDENTITY CASCADE`);
    [{ id: dm }, { id: player }] = await db.insert(users).values([{ name: "DM" }, { name: "Player" }]).returning({ id: users.id });
    [{ id: campaignId }] = await db.insert(campaigns).values({ userId: dm, name: "C" }).returning({ id: campaigns.id });
    await db.insert(campaignPlayers).values({ campaignId, userId: player });
    [{ id: pavis }, { id: helm }] = await db
      .insert(campaignItems)
      .values([
        { campaignId, kind: "equipment", data: { name: "Pavis", type: "shield", maxHp: 10, ac: 1 } },
        { campaignId, kind: "equipment", data: { name: "Hjälm", type: "armor", bodypart: "head", maxHp: 10, ac: 1 } },
      ])
      .returning({ id: campaignItems.id });
  });

  afterAll(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions RESTART IDENTITY CASCADE`);
    await release();
  });

  for (const role of ["DM", "owner"] as const) {
    it(`the ${role}'s save holds a worn shield and armour copy at the stash entry's max`, async () => {
      const id = await arvid({ dmEquipment: [shieldRow(), helmRow()], equippedShield: shieldCopy(6, 6), equippedArmor: [helmCopy(6, 6)] });
      const res = await put(role === "DM" ? dm : player, id, { equippedShield: shieldCopy(50, 50), equippedArmor: [helmCopy(50, 50)] });
      expect(res.status).toBe(200);
      expect(res.body.data.equippedShield).toMatchObject({ hp: 10, maxHp: 10 });
      expect(res.body.data.equippedArmor[0]).toMatchObject({ hp: 10, maxHp: 10 });
      const after = await stored(id);
      expect(after.equippedShield).toMatchObject({ hp: 10, maxHp: 10 });
      expect(after.equippedArmor[0]).toMatchObject({ hp: 10, maxHp: 10 });
    });
  }

  it("a lower HP is kept, and a max the save lowers is the entry's again", async () => {
    const id = await arvid({ dmEquipment: [shieldRow()], equippedShield: shieldCopy(6, 6) });
    const res = await put(player, id, { equippedShield: shieldCopy(3, 4) });
    expect(res.status).toBe(200);
    expect(res.body.data.equippedShield).toMatchObject({ hp: 3, maxHp: 10 });
    expect((await stored(id)).equippedShield).toMatchObject({ hp: 3, maxHp: 10 });
  });

  it("a copy whose row was taken back is held at the stash entry's max", async () => {
    const id = await arvid({ equippedShield: shieldCopy(6, 6) });
    const res = await put(player, id, { equippedShield: shieldCopy(50, 50) });
    expect(res.status).toBe(200);
    expect(res.body.data.equippedShield).toMatchObject({ hp: 10, maxHp: 10 });
  });

  it("the DM's save of the held rows holds their HP at the entry's max", async () => {
    const id = await arvid({ dmEquipment: [shieldRow()], equippedShield: shieldCopy(6, 6) });
    const res = await put(dm, id, { dmEquipment: [{ ...shieldRow(), hp: 50, maxHp: 50 }] });
    expect(res.status).toBe(200);
    expect(res.body.data.dmEquipment[0]).toMatchObject({ hp: 6, maxHp: 10 });
    expect((await stored(id)).dmEquipment[0]).toMatchObject({ hp: 10, maxHp: 10 });
  });

  it("outside a campaign the held row's max holds the copy", async () => {
    const id = await arvid({ dmEquipment: [shieldRow()], equippedShield: shieldCopy(6, 6) }, false);
    const res = await put(player, id, { equippedShield: shieldCopy(50, 50) });
    expect(res.status).toBe(200);
    expect(res.body.data.equippedShield).toMatchObject({ hp: 6, maxHp: 6 });
    expect((await stored(id)).equippedShield).toMatchObject({ hp: 6, maxHp: 6 });
  });

  it("outside a campaign, with no held row, the stored copy's max holds it", async () => {
    const id = await arvid({ equippedShield: shieldCopy(4, 6) }, false);
    const res = await put(player, id, { equippedShield: shieldCopy(50, 50) });
    expect(res.status).toBe(200);
    expect(res.body.data.equippedShield).toMatchObject({ hp: 6, maxHp: 6 });
  });
});
