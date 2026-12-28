import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// A change of class through the API: a save (PUT, owner or DM) or the
// race-class route that changes the stored class sets the arcana, its max and
// the spells from the new class when it does not send them, as the sheet
// does; and the race-class route, or a save that changes the race or class
// without gear of its own, puts the new starting gear on in place of the
// starting gear held, so the starting gear (the character's own) cannot be
// farmed into the pack by changing class back and forth.

const who = vi.hoisted(() => ({ user: null as { id: string; isAdmin: boolean } | null }));
vi.mock("@/lib/auth/api-auth", () => ({
  sessionAuth: async () => (who.user ? { user: who.user } : null),
  apiAuth: async () => (who.user ? { user: who.user } : null),
}));

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("a change of class through the API (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { eq, sql } = await import("drizzle-orm");
  const { users, campaigns, campaignPlayers, characters } = await import("@/lib/db/schema");
  const { activateLiveSystem } = await import("@/systems/load");
  const { CHOOSABLE_CLASS_NAMES, CLASSES } = await import("@/lib/domain/classes");
  const { RACE_NAMES } = await import("@/lib/domain/races");
  const { computeStartingEquipment, computeStartingStats, statsForNewChoice } = await import("@/lib/domain/starting-data");
  const { gearForNewChoice } = await import("@/lib/character/starting-gear");
  const { CharacterDataSchema } = await import("@/lib/schemas/character");
  const { PUT } = await import("./route");
  const raceClass = await import("./race-class/route");

  let release: () => Promise<void> = async () => {};
  let dm: string;
  let player: string;
  let campaignId: number;

  // Read from the game data once this file holds the database (rule 9).
  let arcane = "";
  let plain = "";
  let race = "";
  const readGameData = async (): Promise<void> => {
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
  };

  const add = async (userId: string, data: Record<string, unknown>, over: Partial<typeof characters.$inferInsert> = {}): Promise<number> =>
    (await db.insert(characters).values({ userId, campaignId: null, name: `C${Math.random()}`, data, ...over }).returning({ id: characters.id }))[0].id;
  /** Gear the server puts there (the shop, a give): a sheet save cannot make owned gear. */
  const serverWrite = (id: number, data: Record<string, unknown>) =>
    db.update(characters).set({ data: sql`${characters.data} || ${JSON.stringify(data)}::jsonb` }).where(eq(characters.id, id));
  const stored = async (id: number) => CharacterDataSchema.parse((await db.select({ data: characters.data }).from(characters).where(eq(characters.id, id)))[0].data);

  async function call(
    handler: (req: NextRequest, ctx: { params: Promise<{ id: string }> }) => Promise<Response>,
    method: string,
    path: string,
    as: string,
    id: number,
    body: Record<string, unknown>,
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    who.user = { id: as, isAdmin: false };
    const req = new NextRequest(`http://test/api/characters/${id}${path}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const res = await handler(req, { params: Promise.resolve({ id: String(id) }) });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  }
  const put = (as: string, id: number, data: Record<string, unknown>) => call(PUT, "PUT", "", as, id, { data });
  const choose = (as: string, id: number, cls: string, r: string = race) => call(raceClass.POST, "POST", "/race-class", as, id, { race: r, class: cls });
  /** A worn weapon as the sheet's take-off puts it in the pack: starting gear keeps its marker. */
  const packed = (w: { name: string; starting?: true }) => ({ name: w.name, description: "", quantity: 1, ref: { kind: "weapon" as const, name: w.name }, ...(w.starting ? { starting: true } : {}) });
  /** How many of each gear piece the pack holds, by kind and name. */
  const packCount = (inv: { quantity: number; ref?: { kind: string; name: string } }[]): Record<string, number> => {
    const out: Record<string, number> = {};
    for (const r of inv) if (r.ref) out[`${r.ref.kind}:${r.ref.name}`] = (out[`${r.ref.kind}:${r.ref.name}`] ?? 0) + r.quantity;
    return out;
  };

  /** A character of the arcane class with arcana 10 of its max and two spells. */
  const mage = (): Record<string, unknown> => {
    const max = CLASSES[arcane]?.arcanaMax ?? 0;
    return { race, class: arcane, arcana: Math.min(10, max), maxArcana: max, spells: [{ name: "Spark", selected: true }] };
  };

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
    await readGameData();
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

  it("the owner's PUT {class} from an arcane class to one without resets arcana, its max and the spells", async () => {
    const id = await add(player, mage());
    const res = await put(player, id, { class: plain });
    expect(res.status).toBe(200);
    const after = await stored(id);
    expect([after.class, after.arcana, after.maxArcana, after.spells]).toEqual([plain, 0, 0, []]);
  });

  it("the DM's PUT {class} does the same, also with the step locked", async () => {
    const id = await add(player, mage(), { campaignId, raceClassLocked: true, abilitiesLocked: true });
    expect((await put(dm, id, { class: plain })).status).toBe(200);
    const after = await stored(id);
    expect([after.class, after.arcana, after.maxArcana, after.spells]).toEqual([plain, 0, 0, []]);
  });

  it("the other way the new class's start applies", async () => {
    const id = await add(player, { race, class: plain, arcana: 0, maxArcana: 0 });
    expect((await put(player, id, { class: arcane })).status).toBe(200);
    const cls = CLASSES[arcane];
    const after = await stored(id);
    expect([after.arcana, after.maxArcana]).toEqual([Math.min(cls?.arcanaStart ?? 0, cls?.arcanaMax ?? 0), cls?.arcanaMax]);
  });

  it("a save that sends the class with arcana keeps its own values, held within the max", async () => {
    const id = await add(player, mage());
    expect((await put(player, id, { class: plain, arcana: 3, maxArcana: 5, spells: [{ name: "Kept", selected: true }] })).status).toBe(200);
    const kept = await stored(id);
    expect([kept.arcana, kept.maxArcana, kept.spells.map((s) => s.name)]).toEqual([3, 5, ["Kept"]]);

    const max = CLASSES[arcane]?.arcanaMax ?? 0;
    expect((await put(player, id, { class: arcane, arcana: max + 50 })).status).toBe(200);
    const held = await stored(id);
    expect([held.arcana, held.maxArcana]).toEqual([max, max]);
    // Both sent above the max is refused as before.
    const over = await put(player, id, { class: plain, arcana: 9, maxArcana: 2 });
    expect(over.status).toBe(400);
    expect(over.body).toMatchObject({ code: "maxBelowValue" });
  });

  it("the owner's save of the class while the step is locked changes nothing, and a locked abilities step keeps the spells", async () => {
    const locked = await add(player, mage(), { raceClassLocked: true });
    expect((await put(player, locked, { class: plain })).status).toBe(200);
    expect((await stored(locked)).arcana).toBe(mage().arcana);

    const spells = await add(player, mage(), { abilitiesLocked: true });
    expect((await put(player, spells, { class: plain })).status).toBe(200);
    const after = await stored(spells);
    expect([after.arcana, after.spells.length]).toEqual([0, 1]);
  });

  it("the race-class route resets the arcana as well, for the owner and the DM", async () => {
    const own = await add(player, mage());
    expect((await choose(player, own, plain)).status).toBe(200);
    expect([(await stored(own)).arcana, (await stored(own)).maxArcana]).toEqual([0, 0]);

    const dmEdit = await add(player, mage(), { campaignId, raceClassLocked: true });
    expect((await choose(dm, dmEdit, plain)).status).toBe(200);
    expect([(await stored(dmEdit)).arcana, (await stored(dmEdit)).maxArcana]).toEqual([0, 0]);
  });

  it("the race-class route gives owned starting gear and takes the old set back: no farming, no duplicates", async () => {
    const id = await add(player, {});
    expect((await choose(player, id, arcane)).status).toBe(200);
    const first = await stored(id);
    expect(first.equippedWeapons.length).toBeGreaterThan(0);
    expect(first.equippedWeapons.every((w) => w.owned === true)).toBe(true);

    // Everything taken off into the pack, as the sheet does, and a bought weapon worn.
    const bought = computeStartingEquipment(plain, null).equippedWeapons[0];
    const off = first.equippedWeapons.map(packed);
    await put(player, id, { equippedWeapons: [], inventory: off });
    for (let i = 0; i < 4; i++) {
      const cls = i % 2 === 0 ? plain : arcane;
      expect((await choose(player, id, cls)).status).toBe(200);
      const now = await stored(id);
      // Strip the weapons into the pack again before the next change.
      const pack = [...now.inventory, ...now.equippedWeapons.map(packed)];
      await put(player, id, { equippedWeapons: [], inventory: pack });
    }
    const end = await stored(id);
    const weaponsInPack = end.inventory.filter((r) => r.ref?.kind === "weapon").reduce((n, r) => n + r.quantity, 0);
    expect(weaponsInPack).toBe(computeStartingEquipment(arcane, race).equippedWeapons.length);
    expect(end.inventory.every((r) => typeof r.id === "string")).toBe(true);

    // A bought weapon worn goes to the pack on the next change; the old set does not.
    await serverWrite(id, { equippedWeapons: [{ ...bought, owned: true, starting: undefined }], inventory: [] });
    expect((await choose(player, id, plain)).status).toBe(200);
    const last = await stored(id);
    expect(last.inventory.map((r) => r.ref)).toEqual([{ kind: "weapon", name: bought.name }]);
    expect(last.equippedWeapons).toEqual(computeStartingEquipment(plain, race).equippedWeapons);
  });
  it("a PUT {class} alone puts on the new class's starting set in place of the old", async () => {
    const id = await add(player, {});
    expect((await choose(player, id, arcane)).status).toBe(200);
    expect((await put(player, id, { class: plain })).status).toBe(200);
    const after = await stored(id);
    expect(after.class).toBe(plain);
    expect(after.equippedWeapons).toEqual(computeStartingEquipment(plain, race).equippedWeapons);
    expect(after.equippedArmor).toEqual(computeStartingEquipment(plain, race).equippedArmor);
    expect(after.inventory).toEqual([]);
  });

  it("PUT {class} then the race-class route back, again and again, never grows the pack: owner and DM", async () => {
    for (const [as, over] of [
      [player, {}],
      [dm, { campaignId, raceClassLocked: true }],
    ] as const) {
      const id = await add(player, {}, over);
      expect((await choose(as, id, arcane)).status).toBe(200);
      const set = await stored(id);
      for (let i = 0; i < 3; i++) {
        expect((await put(as, id, { class: plain })).status).toBe(200);
        expect((await choose(as, id, arcane)).status).toBe(200);
        const now = await stored(id);
        expect(now.inventory).toEqual([]);
        expect(now.equippedWeapons).toEqual(set.equippedWeapons);
        expect(now.equippedArmor).toEqual(set.equippedArmor);
      }
    }
  });

  it("the same with the class's set taken off into the pack, and with PUT {race}", async () => {
    const id = await add(player, {});
    expect((await choose(player, id, arcane)).status).toBe(200);
    for (let i = 0; i < 3; i++) {
      const now = await stored(id);
      await put(player, id, { equippedWeapons: [], inventory: [...now.inventory, ...now.equippedWeapons.map(packed)] });
      expect((await put(player, id, { class: plain })).status).toBe(200);
      expect((await choose(player, id, arcane)).status).toBe(200);
    }
    expect(packCount((await stored(id)).inventory)).toEqual({});

    const other = RACE_NAMES.find((r) => r !== race);
    if (!other) return;
    for (let i = 0; i < 3; i++) {
      expect((await put(player, id, { race: other })).status).toBe(200);
      expect((await choose(player, id, arcane)).status).toBe(200);
    }
    const end = await stored(id);
    expect(end.inventory).toEqual([]);
    expect(end.equippedWeapons).toEqual(computeStartingEquipment(arcane, race).equippedWeapons);
  });

  it("a new class never takes a bought copy from the pack when the starting piece is gone", async () => {
    const id = await add(player, {});
    expect((await choose(player, id, arcane)).status).toBe(200);
    const weapon = (await stored(id)).equippedWeapons[0];
    // The starting weapon went away; one of the same name was bought.
    const bought = { name: weapon.name, description: "", quantity: 1, ref: { kind: "weapon" as const, name: weapon.name } };
    await serverWrite(id, { equippedWeapons: [], inventory: [bought] });
    expect((await choose(player, id, plain)).status).toBe(200);
    expect((await stored(id)).inventory).toMatchObject([bought]);
  });

  it("a stale save of the class whose gear conflicts writes neither", async () => {
    const id = await add(player, {});
    expect((await choose(player, id, arcane)).status).toBe(200);
    const before = await stored(id);
    // Another tab bought a rope meanwhile; this tab's class change sends its gear against the old pack.
    await put(player, id, { inventory: [{ name: "Rope", description: "", quantity: 1 }] });
    const gear = computeStartingEquipment(plain, race);
    const res = await call(PUT, "PUT", "", player, id, {
      data: { class: plain, ...gear, inventory: [] },
      base: { class: arcane, equippedWeapons: before.equippedWeapons, equippedArmor: before.equippedArmor, equippedShield: before.equippedShield, inventory: [] },
    });
    expect(res.status).toBe(200);
    expect(res.body.conflicts).toEqual(expect.arrayContaining(["class", "inventory"]));
    const after = await stored(id);
    expect([after.class, after.equippedWeapons]).toEqual([arcane, before.equippedWeapons]);
    expect(after.inventory.map((r) => r.name)).toEqual(["Rope"]);
  });

  describe("gold on a new race or class: the difference in starting gold, silver and copper kept", () => {
    const startGold = (c: string): number => computeStartingStats(race, c).gold ?? 0;
    /** The classes with the least and the most starting gold. */
    const poorAndRich = (): [string, string] => {
      const sorted = [...CHOOSABLE_CLASS_NAMES].sort((a, b) => startGold(a) - startGold(b));
      const [poor, rich] = [sorted[0], sorted[sorted.length - 1]];
      if (startGold(rich) <= startGold(poor)) throw new Error("the game data needs two classes with different starting gold");
      return [poor, rich];
    };
    const purse = async (id: number) => {
      const d = await stored(id);
      return [d.gold, d.silver, d.copper];
    };

    it("the race-class route there and back gives back the original gold", async () => {
      const [poor, rich] = poorAndRich();
      const id = await add(player, { race, class: poor, gold: startGold(poor), silver: 3, copper: 4 });
      expect((await choose(player, id, poor)).status).toBe(200);
      expect(await purse(id)).toEqual([startGold(poor), 3, 4]);
      expect((await choose(player, id, rich)).status).toBe(200);
      expect(await purse(id)).toEqual([startGold(rich), 3, 4]);
      expect((await choose(player, id, poor)).status).toBe(200);
      expect(await purse(id)).toEqual([startGold(poor), 3, 4]);
    });

    it("a PUT {class}, the owner's and the DM's with the step locked, changes the gold the same way", async () => {
      const [poor, rich] = poorAndRich();
      for (const [as, over] of [
        [player, {}],
        [dm, { campaignId, raceClassLocked: true }],
      ] as const) {
        const id = await add(player, { race, class: poor, gold: startGold(poor), silver: 1, copper: 2 }, over);
        expect((await put(as, id, { class: rich })).status).toBe(200);
        expect(await purse(id)).toEqual([startGold(rich), 1, 2]);
        expect((await put(as, id, { class: poor })).status).toBe(200);
        expect(await purse(id)).toEqual([startGold(poor), 1, 2]);
      }
    });

    it("the sheet's race-class section (no coins in the save) gets the difference too", async () => {
      const [poor, rich] = poorAndRich();
      const id = await add(player, { race, class: poor, gold: startGold(poor) });
      expect((await choose(player, id, poor)).status).toBe(200);
      const now = await stored(id);
      const gear = gearForNewChoice(now, now.inventory, computeStartingEquipment(rich, race)) ?? {};
      const res = await put(player, id, { class: rich, ...statsForNewChoice(race, rich, null, now.potions), ...gear, spells: [] });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect((res.body.data as Record<string, unknown>).gold).toBe(startGold(rich));
      expect(await purse(id)).toEqual([startGold(rich), 0, 0]);
    });

    it("buying first and switching twice never gains, and the gold never goes below 0", async () => {
      const [poor, rich] = poorAndRich();
      const id = await add(player, { race, class: poor, gold: startGold(poor) });
      expect((await choose(player, id, poor)).status).toBe(200);
      // A purchase (the server writes the purse).
      await serverWrite(id, { gold: startGold(poor) - 1 });
      await choose(player, id, rich);
      await choose(player, id, poor);
      expect((await stored(id)).gold).toBe(startGold(poor) - 1);
      // Everything spent as the rich class: back to the poor one is 0, not less.
      await choose(player, id, rich);
      await serverWrite(id, { gold: 0 });
      await choose(player, id, poor);
      expect((await stored(id)).gold).toBe(0);
    });

    it("the rich class first: the gold stops at 0, what it could not pay is owed, and switching back never gains", async () => {
      const [poor, rich] = poorAndRich();
      const owed = startGold(rich) - startGold(poor) - 1;
      const id = await add(player, { race, class: rich, gold: 1, silver: 2 });
      for (let loop = 0; loop < 2; loop++) {
        expect((await choose(player, id, poor)).status).toBe(200);
        expect(await purse(id)).toEqual([0, 2, 0]);
        expect((await stored(id)).startingGoldOwed).toBe(owed);
        expect((await put(player, id, { class: rich })).status).toBe(200);
        expect(await purse(id)).toEqual([1, 2, 0]);
        expect((await stored(id)).startingGoldOwed).toBe(0);
      }
    });

    it("no save writes what is owed, the owner's or the DM's: only the change of race or class does", async () => {
      const [poor, rich] = poorAndRich();
      const id = await add(player, { race, class: rich, gold: 1 }, { campaignId });
      expect((await choose(player, id, poor)).status).toBe(200);
      const owed = (await stored(id)).startingGoldOwed;
      expect(owed).toBeGreaterThan(0);
      for (const as of [player, dm]) {
        expect((await put(as, id, { startingGoldOwed: 0 })).status).toBe(200);
        expect((await stored(id)).startingGoldOwed).toBe(owed);
      }
      // Switching back pays what is still owed: 1 gp, as before the first switch.
      expect((await put(player, id, { class: rich })).status).toBe(200);
      expect(await purse(id)).toEqual([1, 0, 0]);
    });

    it("a save that sends its own gold keeps it, and a first class brings its starting gold", async () => {
      const [poor, rich] = poorAndRich();
      const id = await add(player, { race, class: poor, gold: 5 });
      expect((await put(player, id, { class: rich, gold: 1 })).status).toBe(200);
      expect((await stored(id)).gold).toBe(1);
      const none = await add(player, { race, gold: 5, silver: 6 });
      expect((await choose(player, none, rich)).status).toBe(200);
      expect(await purse(none)).toEqual([5 + startGold(rich), 6, 0]);
    });
  });
});
