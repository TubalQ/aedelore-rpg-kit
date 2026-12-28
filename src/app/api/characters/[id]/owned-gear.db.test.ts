import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// Owned gear through a sheet save, against a real Postgres: a
// PUT of the owner or the campaign's DM may move owned gear between the pack
// and the slots, take it away and change a row's text, but never make more
// of it or change whether it is starting gear (ownedGearGrowth). Free picks
// move freely, but only where the sheet picks freely may a save make more
// (freeGearGrowth). Every path the sheet has still saves; each exploit found
// in review is refused.

const who = vi.hoisted(() => ({ user: null as { id: string; isAdmin: boolean } | null }));
vi.mock("@/lib/auth/api-auth", () => ({
  sessionAuth: async () => (who.user ? { user: who.user } : null),
  apiAuth: async () => (who.user ? { user: who.user } : null),
}));

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("owned gear in a sheet save (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { eq, sql } = await import("drizzle-orm");
  const { users, campaigns, campaignPlayers, characters } = await import("@/lib/db/schema");
  const { activateLiveSystem } = await import("@/systems/load");
  const { CHOOSABLE_CLASS_NAMES, CLASSES } = await import("@/lib/domain/classes");
  const { RACE_NAMES } = await import("@/lib/domain/races");
  const { computeStartingEquipment, statsForNewChoice } = await import("@/lib/domain/starting-data");
  const { CharacterDataSchema } = await import("@/lib/schemas/character");
  const eqp = await import("@/lib/character/equipment");
  const { gearForNewChoice } = await import("@/lib/character/starting-gear");
  const { ARMOR, SHIELDS } = await import("@/lib/domain/armor");
  const { packQuantityPatch, replacePackItemPatch } = await import("@/lib/character/inventory");
  const { PUT } = await import("./route");
  const raceClass = await import("./race-class/route");
  const create = await import("../route");

  let release: () => Promise<void> = async () => {};
  let dm: string;
  let player: string;
  let campaignId: number;
  let arcane = "";
  let plain = "";
  let race = "";

  type Data = ReturnType<typeof CharacterDataSchema.parse>;
  const add = async (userId: string, data: Record<string, unknown>, over: Partial<typeof characters.$inferInsert> = {}): Promise<number> =>
    (await db.insert(characters).values({ userId, campaignId, name: `C${Math.random()}`, data, ...over }).returning({ id: characters.id }))[0].id;
  const stored = async (id: number): Promise<Data> =>
    CharacterDataSchema.parse((await db.select({ data: characters.data }).from(characters).where(eq(characters.id, id)))[0].data);

  async function call(
    handler: (req: NextRequest, ctx: { params: Promise<{ id: string }> }) => Promise<Response>,
    path: string,
    method: string,
    as: string,
    id: number,
    body: Record<string, unknown>,
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    who.user = { id: as, isAdmin: false };
    const req = new NextRequest(`http://test/api/characters/${id}${path}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const res = await handler(req, { params: Promise.resolve({ id: String(id) }) });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  }
  const put = (as: string, id: number, data: Record<string, unknown>, base?: Record<string, unknown>) =>
    call(PUT, "", "PUT", as, id, base ? { data, base } : { data });
  const choose = (as: string, id: number, cls: string) => call(raceClass.POST, "/race-class", "POST", as, id, { race, class: cls });
  const refused = (name: string) => ({ code: "ownedGearChanged", params: expect.objectContaining({ name }) });

  /** A character of the arcane class with its starting set worn, through the race-class route. */
  async function made(over: Partial<typeof characters.$inferInsert> = {}): Promise<number> {
    const id = await add(player, {}, over);
    const res = await choose(over.raceClassLocked ? dm : player, id, arcane);
    expect(res.status).toBe(200);
    return id;
  }

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
    await activateLiveSystem();
    const a = CHOOSABLE_CLASS_NAMES.find((c) => (CLASSES[c]?.arcanaMax ?? 0) > 0 && computeStartingEquipment(c, null).equippedWeapons.length > 0);
    const p = CHOOSABLE_CLASS_NAMES.find(
      (c) =>
        (CLASSES[c]?.arcanaMax ?? 0) === 0 &&
        (CLASSES[c]?.arcanaStart ?? 0) === 0 &&
        computeStartingEquipment(c, null).equippedWeapons[0]?.name !== computeStartingEquipment(a ?? "", null).equippedWeapons[0]?.name,
    );
    if (!a || !p) throw new Error("the game data needs a class with arcana and one without, with different weapons");
    [arcane, plain, race] = [a, p, RACE_NAMES[0]];
  }, 600_000);

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions RESTART IDENTITY CASCADE`);
    [{ id: dm }, { id: player }] = await db.insert(users).values([{ name: "DM" }, { name: "Player" }]).returning({ id: users.id });
    [{ id: campaignId }] = await db.insert(campaigns).values({ userId: dm, name: "C" }).returning({ id: campaigns.id });
    await db.insert(campaignPlayers).values({ campaignId, userId: player });
  });

  afterAll(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions RESTART IDENTITY CASCADE`);
    await release();
  });

  describe("exploits are refused, for the owner and the DM", () => {
    it("a pack row with a reference the character does not own", async () => {
      const id = await add(player, {});
      for (const as of [player, dm]) {
        const res = await put(as, id, { inventory: [{ name: "Greataxe", description: "", quantity: 1, ref: { kind: "weapon", name: "Greataxe" } }] });
        expect(res.status).toBe(400);
        expect(res.body).toMatchObject({ ...refused("Greataxe"), params: { field: "inventory", name: "Greataxe" } });
      }
      expect((await stored(id)).inventory).toEqual([]);
    });

    it("a quantity raised on a starting row (two starting weapons)", async () => {
      const id = await made();
      const worn = await stored(id);
      expect((await put(player, id, eqp.takeOffWeaponPatch(worn, 0))).status).toBe(200);
      const packed = await stored(id);
      for (const as of [player, dm]) {
        const res = await put(as, id, packQuantityPatch(packed, 0, 2) ?? {});
        expect(res.status).toBe(400);
        expect(res.body).toMatchObject(refused(worn.equippedWeapons[0].name));
      }
      expect((await stored(id)).inventory).toEqual(packed.inventory);
    });

    it("the starting flag removed from a row, or added to one", async () => {
      const id = await made();
      const worn = await stored(id);
      await put(player, id, eqp.takeOffWeaponPatch(worn, 0));
      const packed = await stored(id);
      const { starting: _s, ...unmarked } = packed.inventory[0];
      for (const as of [player, dm]) expect((await put(as, id, { inventory: [unmarked] })).status).toBe(400);
      expect((await stored(id)).inventory).toEqual(packed.inventory);

      const club = { name: "Club", description: "", quantity: 1, ref: { kind: "weapon" as const, name: "Club" } };
      await db.update(characters).set({ data: sql`${characters.data} || ${JSON.stringify({ inventory: [club] })}::jsonb` }).where(eq(characters.id, id));
      expect((await put(player, id, { inventory: [{ ...club, starting: true }] })).status).toBe(400);
    });

    it("the starting flag on a row without a reference, which would keep it from a thief while the step is open", async () => {
      const ruby = { name: "Ruby", description: "", quantity: 5, id: "dddddddddddd" };
      const id = await add(player, { inventory: [ruby] });
      for (const as of [player, dm]) {
        const res = await put(as, id, { inventory: [{ ...ruby, starting: true }] });
        expect(res.status).toBe(400);
        expect(res.body).toMatchObject({ code: "ownedGearChanged", params: { field: "inventory", name: "Ruby" } });
      }
      expect((await stored(id)).inventory).toEqual([ruby]);
    });

    it("a worn piece marked owned, or a pack row kept while it is equipped", async () => {
      const id = await add(player, { equippedWeapons: [{ name: "Club", damage: "1d4", bonus: "+0", range: "", break: 0 }] });
      const free = await stored(id);
      expect((await put(player, id, { equippedWeapons: [{ ...free.equippedWeapons[0], owned: true }] })).status).toBe(400);
      // A free pick taken off into the pack, as an older sheet saved it.
      expect((await put(player, id, { equippedWeapons: [], inventory: [{ name: "Club", description: "", quantity: 1, ref: { kind: "weapon", name: "Club" } }] })).status).toBe(400);
      expect(await stored(id)).toEqual(free);
    });

    it("a save without a base that brings back a row the character gave away", async () => {
      const id = await made();
      await put(player, id, eqp.takeOffWeaponPatch(await stored(id), 0));
      const before = await stored(id);
      // The row left (a give, a theft): the server wrote the pack.
      await db.update(characters).set({ data: sql`${characters.data} || ${JSON.stringify({ inventory: [] })}::jsonb` }).where(eq(characters.id, id));
      expect((await put(player, id, { inventory: before.inventory })).status).toBe(400);
      // With its base the stale tab's pack is a conflict, not written.
      const stale = await put(player, id, { inventory: before.inventory }, { inventory: before.inventory });
      expect(stale.status).toBe(200);
      expect(stale.body.conflicts).toEqual(["inventory"]);
      expect((await stored(id)).inventory).toEqual([]);
    });

    it("a class change with the sheet's gear plus the old starting set kept", async () => {
      const id = await made();
      const now = await stored(id);
      const gear = gearForNewChoice(now, now.inventory, computeStartingEquipment(plain, race));
      if (!gear) throw new Error("no gear for the new class");
      const kept = now.equippedWeapons.map((w) => ({ name: w.name, description: "", quantity: 1, ref: { kind: "weapon", name: w.name }, starting: true }));
      const res = await put(player, id, { class: plain, ...gear, inventory: [...gear.inventory, ...kept] });
      expect(res.status).toBe(400);
      expect((await stored(id)).class).toBe(arcane);
    });
  });

  describe("a new character", () => {
    const post = async (body: Record<string, unknown>) => {
      who.user = { id: player, isAdmin: false };
      const req = new NextRequest("http://test/api/characters", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const res = await create.POST(req, { params: Promise.resolve({}) });
      return { status: res.status, body: (await res.json()) as Record<string, unknown> };
    };

    it("starts with the server's starting set, and the wizard's data makes no owned gear", async () => {
      const ok = await post({ name: "Ny", raceClass: { race, class: arcane }, data: { avatarSeed: "x" } });
      expect(ok.status).toBe(201);
      const smuggled = { inventory: [{ name: "Greataxe", description: "", quantity: 9, ref: { kind: "weapon", name: "Greataxe" } }] };
      const res = await post({ name: "Fusk", raceClass: { race, class: arcane }, data: smuggled });
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject(refused("Greataxe"));
      const worn = { equippedWeapons: [{ name: "Club", damage: "1d4", bonus: "+0", range: "", break: 0, owned: true }] };
      expect((await post({ name: "Fusk2", data: worn })).status).toBe(400);
    });
  });

  // A Leather Cap's ref.hp 9 with max 2 was stored. A save holds the
  // gear's HP at its max silently (capGearHp), since the sheet writes these
  // lists whole; the owned-gear check still passes, as it never reads HP.
  describe("gear HP is held at its max", () => {
    const piece = () => {
      const p = ARMOR.find((a) => a.hp >= 2);
      const s = SHIELDS.find((x) => x.hp >= 2);
      if (!p || !s) throw new Error("the game data needs an armor piece and a shield with HP");
      return { p, s };
    };
    const worn = (p: (typeof ARMOR)[number], hp: number) => ({ name: p.name, bodypart: p.bodypart, ac: p.ac, hp, maxHp: p.hp, disadvantage: p.disadvantage, owned: true as const });
    const shieldOn = (s: (typeof SHIELDS)[number], hp: number) => ({ name: s.name, ac: s.ac, hp, maxHp: s.hp, damage: s.damage, disadvantage: s.disadvantage, owned: true as const });
    const row = (p: (typeof ARMOR)[number], hp?: number) => ({
      name: p.name,
      description: "",
      quantity: 1,
      ref: { kind: "armor" as const, name: p.name, bodypart: p.bodypart, ...(hp === undefined ? {} : { hp }) },
    });

    it("worn armor, the shield and a pack row's ref.hp, for the owner and the DM", async () => {
      const { p, s } = piece();
      const id = await add(player, { inventory: [row(p, 1)], equippedArmor: [worn(p, 1)], equippedShield: shieldOn(s, 1) });
      for (const as of [player, dm]) {
        const res = await put(as, id, { inventory: [row(p, p.hp + 7)], equippedArmor: [worn(p, p.hp + 40)], equippedShield: shieldOn(s, s.hp + 9) });
        expect(res.status, JSON.stringify(res.body)).toBe(200);
        const after = await stored(id);
        expect(after.equippedArmor[0]).toMatchObject({ hp: p.hp, maxHp: p.hp });
        expect(after.equippedShield).toMatchObject({ hp: s.hp, maxHp: s.hp });
        // At or above the catalog's HP the piece is whole: no hp, as a whole piece taken off has none.
        expect(after.inventory[0].ref).toEqual({ kind: "armor", name: p.name, bodypart: p.bodypart });
        await put(as, id, { inventory: [row(p, 1)], equippedArmor: [worn(p, 1)], equippedShield: shieldOn(s, 1) });
      }
    });

    it("a damaged piece below its max is stored as sent", async () => {
      const { p } = piece();
      const id = await add(player, { inventory: [row(p)], equippedArmor: [worn(p, p.hp)] });
      expect((await put(player, id, { inventory: [row(p, p.hp - 1)], equippedArmor: [worn(p, p.hp - 1)] })).status).toBe(200);
      const after = await stored(id);
      expect(after.inventory[0].ref?.hp).toBe(p.hp - 1);
      expect(after.equippedArmor[0].hp).toBe(p.hp - 1);
    });

    it("a value stored above the max before is held at the next save that sends it", async () => {
      const { p } = piece();
      const id = await add(player, { inventory: [row(p, p.hp + 7)], equippedArmor: [worn(p, p.hp + 7)] });
      const before = await stored(id);
      const res = await put(player, id, { inventory: before.inventory, equippedArmor: before.equippedArmor }, { inventory: before.inventory, equippedArmor: before.equippedArmor });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const after = await stored(id);
      expect(after.inventory[0].ref).toEqual({ kind: "armor", name: p.name, bodypart: p.bodypart });
      expect(after.equippedArmor[0].hp).toBe(p.hp);
    });

    it("a raised maxHp sent with the HP is held at the catalog piece's", async () => {
      const { p, s } = piece();
      const id = await add(player, { equippedArmor: [worn(p, 1)], equippedShield: shieldOn(s, 1) });
      const res = await put(player, id, { equippedArmor: [{ ...worn(p, p.hp + 7), maxHp: p.hp + 7 }], equippedShield: { ...shieldOn(s, s.hp + 9), maxHp: s.hp + 9 } });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const after = await stored(id);
      expect(after.equippedArmor[0]).toMatchObject({ hp: p.hp, maxHp: p.hp });
      expect(after.equippedShield).toMatchObject({ hp: s.hp, maxHp: s.hp });
    });

    it("a capped save whose answer was lost is no conflict when it is sent again", async () => {
      const { p } = piece();
      const torch = { name: "Torch", description: "", quantity: 1 };
      const id = await add(player, { inventory: [row(p, p.hp + 7), torch], equippedArmor: [worn(p, p.hp + 7)] });
      const base = await stored(id);
      // The sheet changes the torch and sends the legacy values above the max as they are.
      const sent = { inventory: [base.inventory[0], { ...base.inventory[1], quantity: 2 }], equippedArmor: base.equippedArmor };
      const first = await call(PUT, "", "PUT", player, id, { data: sent, base: { inventory: base.inventory, equippedArmor: base.equippedArmor } });
      expect(first.status, JSON.stringify(first.body)).toBe(200);
      // Its answer was lost: the retry sends the same save, its base unchanged, and what it tried.
      const retry = await call(PUT, "", "PUT", player, id, { data: sent, base: { inventory: base.inventory, equippedArmor: base.equippedArmor }, tried: sent });
      expect(retry.status, JSON.stringify(retry.body)).toBe(200);
      expect(retry.body).not.toHaveProperty("conflicts");
      const after = await stored(id);
      expect(after.inventory.map((r) => [r.name, r.quantity, r.ref?.hp])).toEqual([
        [p.name, 1, undefined],
        ["Torch", 2, undefined],
      ]);
      expect(after.equippedArmor[0].hp).toBe(p.hp);
    });

    it("a new character's free picks are held too", async () => {
      const { p } = piece();
      who.user = { id: player, isAdmin: false };
      const { owned: _o, ...free } = worn(p, p.hp + 5);
      const req = new NextRequest("http://test/api/characters", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Ny", data: { equippedArmor: [free] } }) });
      const res = await create.POST(req, { params: Promise.resolve({}) });
      expect(res.status).toBe(201);
      const { id } = (await res.json()) as { id: number };
      expect((await stored(id)).equippedArmor[0]).toMatchObject({ hp: p.hp, maxHp: p.hp });
    });
  });

  describe("the sheet's own paths still save", () => {

    it("edits a row's text and lowers its count, also from a tab without row ids (withStoredRowIds)", async () => {
      const club = { name: "Club", description: "", quantity: 3, ref: { kind: "weapon" as const, name: "Club" } };
      const id = await add(player, { inventory: [club] });
      const data = await stored(id);
      const edited = replacePackItemPatch(data, 0, { name: "Grandpa's club", description: "Knotted", quantity: 3 });
      expect((await put(player, id, edited, { inventory: data.inventory })).status).toBe(200);
      const after = await stored(id);
      expect(after.inventory).toEqual([{ ...data.inventory[0], name: "Grandpa's club", description: "Knotted", id: expect.any(String) }]);
      // An older tab sends the rows without their ids, with a base that has none either.
      const { id: _rowId, ...noId } = after.inventory[0];
      expect((await put(player, id, { inventory: [{ ...noId, quantity: 2 }] }, { inventory: [noId] })).status).toBe(200);
      // The changed row is no stored row, so it gets a fresh id (withRowIds).
      expect((await stored(id)).inventory).toEqual([{ ...after.inventory[0], quantity: 2, id: expect.any(String) }]);
    });

    it("a wildshape sets the weapons aside and Revert brings them back", async () => {
      const id = await made();
      const worn = await stored(id);
      const shift = {
        transformState: { active: "wolf", charges: 1, maxCharges: 2, originalData: { hp: worn.hp, maxHp: worn.maxHp, equippedWeapons: worn.equippedWeapons } },
        equippedWeapons: [{ name: "Bite", damage: "1d6", bonus: "+2", range: "", break: 0 }],
      };
      expect((await put(player, id, shift)).status).toBe(200);
      const shifted = await stored(id);
      const revert = { transformState: { ...shifted.transformState, active: null, originalData: {} }, equippedWeapons: worn.equippedWeapons };
      expect((await put(player, id, revert)).status).toBe(200);
      expect((await stored(id)).equippedWeapons).toEqual(worn.equippedWeapons);
    });

    it("the sheet's race-class section: a new class with the gear it works out, owner and DM", async () => {
      for (const [as, over] of [
        [player, {}],
        [dm, { raceClassLocked: true }],
      ] as const) {
        const id = await made(over);
        const now = await stored(id);
        const next = computeStartingEquipment(plain, race);
        const gear = gearForNewChoice(now, now.inventory, next) ?? {};
        // In a campaign the sheet keeps Worthiness (the DM's).
        const { worthiness: _w, ...stats } = statsForNewChoice(race, plain, null, now.potions);
        const res = await put(as, id, { class: plain, ...stats, ...gear, spells: [] });
        expect(res.status, JSON.stringify(res.body)).toBe(200);
        const after = await stored(id);
        expect(after.class).toBe(plain);
        expect(after.equippedWeapons).toEqual(next.equippedWeapons);
      }
    });

    it("the race-class route and a PUT of the class alone (server-built gear) are not refused", async () => {
      const id = await made();
      expect((await put(player, id, { class: plain })).status).toBe(200);
      expect((await choose(player, id, arcane)).status).toBe(200);
      expect((await stored(id)).equippedWeapons).toEqual(computeStartingEquipment(arcane, race).equippedWeapons);
    });
  });

  describe("free picks: they move freely, but a locked campaign character conjures none", () => {
    const clubRef = { kind: "weapon" as const, name: "Club" };
    const freeRow = { name: "Club", description: "", quantity: 1, ref: clubRef, free: true };

    it("lets a free row be written where the sheet picks freely: the step open, no campaign, the DM", async () => {
      const open = await add(player, {});
      expect((await put(player, open, { inventory: [freeRow] })).status).toBe(200);
      const solo = await add(player, {}, { campaignId: null, raceClassLocked: true });
      expect((await put(player, solo, { inventory: [freeRow] })).status).toBe(200);
      const locked = await add(player, {}, { raceClassLocked: true });
      expect((await put(dm, locked, { inventory: [freeRow] })).status).toBe(200);
      expect((await stored(locked)).inventory).toEqual([{ ...freeRow, id: expect.any(String) }]);
    });
  });

  describe("arcana on a class change", () => {
    it("is refused above 0 for a class without arcana, for the owner and the DM", async () => {
      const max = CLASSES[arcane]?.arcanaMax ?? 0;
      const id = await add(player, { race, class: arcane, arcana: max, maxArcana: max });
      for (const as of [player, dm]) {
        const res = await put(as, id, { class: plain, arcana: 3 });
        expect(res.status).toBe(400);
        expect(res.body).toMatchObject({ code: "valueAboveMax", params: { field: "arcana", max: 0, maxField: "maxArcana" } });
      }
      const after = await stored(id);
      expect([after.class, after.arcana, after.maxArcana]).toEqual([arcane, max, max]);
      expect((await put(player, id, { class: plain, arcana: 0 })).status).toBe(200);
      expect([(await stored(id)).arcana, (await stored(id)).maxArcana]).toEqual([0, 0]);
    });
  });
});
