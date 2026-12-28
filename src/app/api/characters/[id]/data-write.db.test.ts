import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { PACK_ROW_ID_PATTERN } from "@/lib/schemas/character";

// A save ran each value through the tolerant read schema, so a
// bad value (hp "abc", race 42, an encounter status the schema does not
// know) was stored as its default over the good value while the API answered
// 200. A save is now refused with 400 and the code invalidDataField, the
// field named, and nothing in the request is stored.

const who = vi.hoisted(() => ({ user: null as { id: string; isAdmin: boolean } | null }));
vi.mock("@/lib/auth/api-auth", () => ({
  sessionAuth: async () => (who.user ? { user: who.user } : null),
  apiAuth: async () => (who.user ? { user: who.user } : null),
}));

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("character and session saves refuse invalid values (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { eq, sql } = await import("drizzle-orm");
  const { users, campaigns, characters, gameSessions } = await import("@/lib/db/schema");
  const characterRoute = await import("./route");
  const createRoute = await import("@/app/api/characters/route");
  const sessionRoute = await import("@/app/api/sessions/[id]/route");

  let release: () => Promise<void> = async () => {};
  let dm: string;
  let campaignId: number;

  async function send(
    handler: (req: NextRequest, ctx: { params: Promise<{ id: string }> }) => Promise<Response>,
    method: string,
    path: string,
    id: number,
    body: unknown,
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    who.user = { id: dm, isAdmin: false };
    const req = new NextRequest(`http://test${path}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const res = await handler(req, { params: Promise.resolve({ id: String(id) }) });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  }

  const storedCharacter = async (id: number) =>
    (await db.select({ name: characters.name, data: characters.data }).from(characters).where(eq(characters.id, id)))[0];
  const storedSession = async (id: number) =>
    (await db.select({ data: gameSessions.data }).from(gameSessions).where(eq(gameSessions.id, id)))[0].data as Record<string, unknown>;

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
  }, 600_000);

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions RESTART IDENTITY CASCADE`);
    [{ id: dm }] = await db.insert(users).values({ name: "DM" }).returning({ id: users.id });
    [{ id: campaignId }] = await db.insert(campaigns).values({ userId: dm, name: "C" }).returning({ id: campaigns.id });
  });

  afterAll(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions RESTART IDENTITY CASCADE`);
    await release();
  });

  it("a character save with a bad value is refused with the field named, and the stored values stay", async () => {
    const [{ id }] = await db
      .insert(characters)
      .values({ userId: dm, name: "Bo", data: { hp: 12, race: "Human", attributes: { Strength: 2 } } })
      .returning({ id: characters.id });
    for (const [data, field] of [
      [{ hp: "abc" }, "hp"],
      [{ hp: -5 }, "hp"],
      [{ race: 42 }, "race"],
      [{ attributes: { Strength: 3, Dexterity: -1 } }, "attributes.Dexterity"],
    ] as const) {
      const res = await send(characterRoute.PUT, "PUT", `/api/characters/${id}`, id, { name: "Bosse", data });
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: "invalidDataField", params: { field } });
    }
    // Nothing of the refused requests was stored, the name with them.
    expect(await storedCharacter(id)).toEqual({ name: "Bo", data: { hp: 12, race: "Human", attributes: { Strength: 2 } } });

    const ok = await send(characterRoute.PUT, "PUT", `/api/characters/${id}`, id, { data: { hp: "7", attributes: { Strength: 3 } } });
    expect(ok.status).toBe(200);
    expect((await storedCharacter(id)).data).toMatchObject({ hp: 7, attributes: { Strength: 3 } });
  });

  it("a new character with bad wizard data is not created", async () => {
    who.user = { id: dm, isAdmin: false };
    const req = new NextRequest("http://test/api/characters", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Cora", data: { gold: -1 } }),
    });
    const res = await createRoute.POST(req, undefined);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "invalidDataField", params: { field: "gold" } });
    expect(await db.select({ id: characters.id }).from(characters)).toEqual([]);
  });

  it("a session save with a bad list element is refused, and the stored list stays", async () => {
    const [{ id }] = await db
      .insert(gameSessions)
      .values({ campaignId, userId: dm, sessionNumber: 1, data: { encounters: [{ name: "Ambush", status: "started" }] } })
      .returning({ id: gameSessions.id });
    const res = await send(sessionRoute.PUT, "PUT", `/api/sessions/${id}`, id, {
      data: { encounters: [{ name: "Ambush", status: "defeated" }], hook: "A new hook" },
    });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "invalidDataField", params: { field: "encounters[0].status" } });
    expect(await storedSession(id)).toEqual({ encounters: [{ name: "Ambush", status: "started" }] });

    const ok = await send(sessionRoute.PUT, "PUT", `/api/sessions/${id}`, id, {
      data: { encounters: [{ name: "Ambush", status: "completed" }] },
      // The base is read like stored data: a value in it that the strict form
      // would refuse (day {} reads as no day) does not stop the save.
      base: { encounters: [{ name: "Ambush", status: "started", day: {} }] },
    });
    expect(ok.status).toBe(200);
    expect(((await storedSession(id)).encounters as { status: string }[])[0].status).toBe("completed");
  });

  // A pack row carries an id and keys a newer release wrote
  // (release A keeps them), and every row is stored with an id: one a save
  // brings without, or that another row of the pack already has, gets a fresh
  // one on the server (release B).
  describe("pack row ids", () => {
    const ROPE = { name: "Rope", description: "", quantity: 1, id: "0123456789ab", future: { x: 1 } };
    const TORCH = { name: "Torch", description: "", quantity: 2 };
    const ANY_ID = expect.stringMatching(PACK_ROW_ID_PATTERN);
    const packOf = async (id: number) => ((await storedCharacter(id)).data as { inventory: { id?: unknown }[] }).inventory;
    const answeredPack = (res: { body: Record<string, unknown> }) => (res.body.data as { inventory: unknown }).inventory;

    it("a save stores a sent id and an unknown key, gives a row without an id one, and answers with what it stored", async () => {
      const [{ id }] = await db.insert(characters).values({ userId: dm, name: "Bo", data: {} }).returning({ id: characters.id });
      const res = await send(characterRoute.PUT, "PUT", `/api/characters/${id}`, id, { data: { inventory: [ROPE, TORCH] } });
      expect(res.status).toBe(200);
      const stored = await packOf(id);
      expect(stored).toEqual([ROPE, { ...TORCH, id: ANY_ID }]);
      expect(stored[1].id).not.toBe(ROPE.id);
      expect(answeredPack(res)).toEqual(stored);
    });

    it("a malformed id is refused with the field named, and the stored pack stays", async () => {
      const [{ id }] = await db.insert(characters).values({ userId: dm, name: "Bo", data: { inventory: [ROPE] } }).returning({ id: characters.id });
      const res = await send(characterRoute.PUT, "PUT", `/api/characters/${id}`, id, { data: { inventory: [{ ...ROPE, id: "XYZ" }] } });
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: "invalidDataField", params: { field: "inventory[0].id" } });
      expect(await packOf(id)).toEqual([ROPE]);
    });

    it("a save that would store an id twice is repaired: the first row keeps it, the second gets a fresh one", async () => {
      const [{ id }] = await db.insert(characters).values({ userId: dm, name: "Bo", data: {} }).returning({ id: characters.id });
      const copy = { ...TORCH, id: ROPE.id };
      const res = await send(characterRoute.PUT, "PUT", `/api/characters/${id}`, id, { data: { inventory: [ROPE, copy] } });
      expect(res.status).toBe(200);
      const stored = await packOf(id);
      expect(stored).toEqual([ROPE, { ...copy, id: ANY_ID }]);
      expect(stored[1].id).not.toBe(ROPE.id);
      expect(answeredPack(res)).toEqual(stored);
    });

    it("a save with a base that has the ids is no conflict, and keeps them", async () => {
      const torch = { ...TORCH, id: "bbbbbbbbbbbb" };
      const [{ id }] = await db.insert(characters).values({ userId: dm, name: "Bo", data: { inventory: [ROPE, torch] } }).returning({ id: characters.id });
      const res = await send(characterRoute.PUT, "PUT", `/api/characters/${id}`, id, {
        data: { inventory: [{ ...ROPE, quantity: 3 }, torch] },
        base: { inventory: [ROPE, torch] },
      });
      expect(res.status).toBe(200);
      expect(res.body.conflicts).toBeUndefined();
      expect(await packOf(id)).toEqual([{ ...ROPE, quantity: 3 }, torch]);
    });

    // A tab of release A mints no ids: a save of it that landed with its
    // answer lost is retried with the rows as it sent them, without the id
    // the server gave the new row. That is the tab's own save, no conflict.
    it("a retry from a tab without ids of a save that landed is no conflict, and the row keeps the id it got", async () => {
      const [{ id }] = await db.insert(characters).values({ userId: dm, name: "Bo", data: { inventory: [ROPE] } }).returning({ id: characters.id });
      const sent = { data: { inventory: [ROPE, TORCH] }, base: { inventory: [ROPE] } };
      expect((await send(characterRoute.PUT, "PUT", `/api/characters/${id}`, id, sent)).status).toBe(200);
      const [, landed] = await packOf(id);
      expect(landed.id).toEqual(ANY_ID);
      const res = await send(characterRoute.PUT, "PUT", `/api/characters/${id}`, id, { ...sent, tried: sent.data });
      expect(res.status).toBe(200);
      expect(res.body.conflicts).toBeUndefined();
      expect(await packOf(id)).toEqual([ROPE, { ...TORCH, id: landed.id }]);
    });

    // A tab loaded before the rows had ids (migration 0049) has a base
    // without them: the rows nobody changed are no conflict and keep their
    // ids; a row someone else changed meanwhile still is one.
    it("a save from a tab loaded before the rows had ids is no conflict, and the unchanged rows keep their ids", async () => {
      const torch = { ...TORCH, id: "bbbbbbbbbbbb" };
      const [{ id }] = await db.insert(characters).values({ userId: dm, name: "Bo", data: { inventory: [ROPE, torch] } }).returning({ id: characters.id });
      const { id: _rope, ...ropeWithout } = ROPE;
      const res = await send(characterRoute.PUT, "PUT", `/api/characters/${id}`, id, {
        data: { inventory: [ropeWithout, { ...TORCH, quantity: 5 }] },
        base: { inventory: [ropeWithout, TORCH] },
      });
      expect(res.status).toBe(200);
      expect(res.body.conflicts).toBeUndefined();
      const stored = await packOf(id);
      expect(stored).toEqual([ROPE, { ...TORCH, quantity: 5, id: ANY_ID }]);
      expect(stored[1].id).not.toBe(ROPE.id);

      const later = await send(characterRoute.PUT, "PUT", `/api/characters/${id}`, id, {
        data: { inventory: [ropeWithout] },
        base: { inventory: [ropeWithout, TORCH] },
      });
      expect(later.body.conflicts).toEqual(["inventory"]);
      expect(await packOf(id)).toEqual(stored);
    });

    it("the campaign's DM saving a player's pack keeps the ids, and fills a missing one, too", async () => {
      const [{ id: player }] = await db.insert(users).values({ name: "P" }).returning({ id: users.id });
      const [{ id }] = await db
        .insert(characters)
        .values({ userId: player, campaignId, name: "Pia", data: { inventory: [ROPE, TORCH] } })
        .returning({ id: characters.id });
      const res = await send(characterRoute.PUT, "PUT", `/api/characters/${id}`, id, {
        data: { inventory: [TORCH, { ...ROPE, description: "Tarred" }] },
        base: { inventory: [ROPE, TORCH] },
      });
      expect(res.status).toBe(200);
      expect(await packOf(id)).toEqual([{ ...TORCH, id: ANY_ID }, { ...ROPE, description: "Tarred" }]);
    });

    it("rows a save brings without ids are stored read as before, each with an id", async () => {
      const [{ id }] = await db.insert(characters).values({ userId: dm, name: "Bo", data: {} }).returning({ id: characters.id });
      const res = await send(characterRoute.PUT, "PUT", `/api/characters/${id}`, id, { data: { inventory: [{ name: " Torch ", quantity: "2" }, { name: "Torch" }] } });
      expect(res.status).toBe(200);
      const stored = await packOf(id);
      expect(stored).toEqual([{ ...TORCH, id: ANY_ID }, { name: "Torch", description: "", quantity: 1, id: ANY_ID }]);
      expect(stored[0].id).not.toBe(stored[1].id);
    });

    it("a new character's pack from the wizard is stored with ids", async () => {
      who.user = { id: dm, isAdmin: false };
      const req = new NextRequest("http://test/api/characters", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Cora", data: { inventory: [TORCH, ROPE] } }),
      });
      const res = await createRoute.POST(req, undefined);
      expect(res.status).toBe(201);
      const { id } = (await res.json()) as { id: number };
      expect(await packOf(id)).toEqual([{ ...TORCH, id: ANY_ID }, ROPE]);
    });
  });
});
