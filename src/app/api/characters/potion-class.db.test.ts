import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { PotionData } from "@/lib/domain/potions";

// A save may not raise the count of a potion the
// character's class does not have (onlyClasses), for the owner and the DM
// alike; the count may stay or fall. The class is the one the save stores: a
// class changed in the same save counts, and a character without a class
// raises only the potions for every class. Through the PUT route, as the
// sheet and the MCP call it; the game is the bundled seed. Same setup as the
// other *.db.test.ts files.

const who = vi.hoisted(() => ({ user: null as { id: string; isAdmin: boolean } | null }));
vi.mock("@/lib/auth/api-auth", () => ({
  sessionAuth: async () => (who.user ? { user: who.user } : null),
  apiAuth: async () => (who.user ? { user: who.user } : null),
}));

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("a class potion on a character save (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { eq, sql } = await import("drizzle-orm");
  const { users, campaigns, campaignPlayers, characters } = await import("@/lib/db/schema");
  const { getPotions, potionLabel } = await import("@/lib/domain/potions");
  const { CHOOSABLE_CLASS_NAMES } = await import("@/lib/domain/classes");
  const { tClass } = await import("@/lib/i18n/game-terms");
  const characterRoute = await import("./[id]/route");

  // A potion only some classes have, a class that has it and one that does not, and a potion for every class.
  const classPotion = getPotions().find((p) => (p.onlyClasses?.length ?? 0) > 0);
  const everyClass = getPotions().find((p) => (p.onlyClasses?.length ?? 0) === 0 && (p.max === 0 || p.max >= 2));

  let release: () => Promise<void> = async () => {};
  let owner: string;
  let dm: string;
  let hero: number;
  let campaignId: number;

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
    const [{ count }] = Array.from(await db.execute(sql`SELECT count(*)::int AS count FROM characters`)) as { count: number }[];
    if (count > 0) throw new Error("TEST_DATABASE_URL must point at an empty throwaway database");
  }, 600_000);

  const truncate = () => db.execute(sql`TRUNCATE users, campaigns, campaign_players, characters RESTART IDENTITY CASCADE`);

  beforeEach(async () => {
    await truncate();
    [{ id: owner }, { id: dm }] = await db.insert(users).values([{ name: "P" }, { name: "DM" }]).returning({ id: users.id });
    [{ id: campaignId }] = await db.insert(campaigns).values({ userId: dm, name: "Test" }).returning({ id: campaigns.id });
    await db.insert(campaignPlayers).values({ campaignId, userId: owner });
    [{ id: hero }] = await db.insert(characters).values({ userId: owner, campaignId, name: "Hero", data: {} }).returning({ id: characters.id });
    who.user = { id: owner, isAdmin: false };
  });
  afterAll(async () => {
    await truncate();
    await release();
  });

  // In a campaign only the DM sets the counts with a save: the owner's saves
  // run with the character outside the campaign, the DM's inside it.
  const put = async (body: unknown): Promise<{ status: number; body: Record<string, unknown> }> => {
    await db.update(characters).set({ campaignId: who.user?.id === owner ? null : campaignId }).where(eq(characters.id, hero));
    const req = new NextRequest("http://test/api", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const res = await characterRoute.PUT(req, { params: Promise.resolve({ id: String(hero) }) });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  const as = (userId: string): void => {
    who.user = { id: userId, isAdmin: false };
  };
  const setData = (data: Record<string, unknown>) => db.update(characters).set({ data }).where(eq(characters.id, hero));
  const stored = async () => (await db.select({ data: characters.data }).from(characters).where(eq(characters.id, hero)))[0]?.data as { class?: string | null; potions?: Record<string, number> };
  const refusal = (p: PotionData) => {
    const list = (locale: "sv" | "en") => (p.onlyClasses ?? []).map((c) => tClass(c, locale)).join(", ");
    return {
      code: "potionNotForClass",
      params: { field: "potions", potion: potionLabel(p, "en"), potionSv: potionLabel(p, "sv"), classes: list("en"), classesSv: list("sv") },
    };
  };

  it.skipIf(!classPotion)("refuses a raise for a class without the potion, for the owner and the DM, and saves nothing", async () => {
    const p = classPotion!;
    const other = CHOOSABLE_CLASS_NAMES.find((c) => !p.onlyClasses!.includes(c));
    if (!other) return;
    await setData({ class: other, potions: { [p.id]: 1 } });
    for (const userId of [owner, dm]) {
      as(userId);
      const out = await put({ data: { potions: { [p.id]: 2 } } });
      expect(out.status).toBe(400);
      expect(out.body).toMatchObject(refusal(p));
      expect(out.body.details).toEqual({ field: "potions", classes: p.onlyClasses });
    }
    expect((await stored()).potions).toEqual({ [p.id]: 1 });
  });

  it.skipIf(!classPotion)("lets the count stay or fall for a class without the potion, with a raise of a potion for every class", async () => {
    const p = classPotion!;
    const other = CHOOSABLE_CLASS_NAMES.find((c) => !p.onlyClasses!.includes(c));
    if (!other) return;
    const shared = everyClass ? { [everyClass.id]: 2 } : {};
    await setData({ class: other, potions: { [p.id]: 2 } });
    expect((await put({ data: { potions: { [p.id]: 2, ...shared } } })).status).toBe(200);
    as(dm);
    expect((await put({ data: { potions: { [p.id]: 1 } } })).status).toBe(200);
    expect((await stored()).potions).toEqual({ [p.id]: 1, ...shared });
  });

  it.skipIf(!classPotion)("counts the class the save stores: a new class in the same save", async () => {
    const p = classPotion!;
    const has = p.onlyClasses![0];
    const other = CHOOSABLE_CLASS_NAMES.find((c) => !p.onlyClasses!.includes(c));
    if (!other) return;
    await setData({ class: other, potions: { [p.id]: 0 } });
    // To a class that has it: the raise goes through with the class.
    expect((await put({ data: { class: has, potions: { [p.id]: 1 } } })).status).toBe(200);
    expect(await stored()).toMatchObject({ class: has, potions: { [p.id]: 1 } });
    // Back to one that does not: a raise is refused, and the class is not saved either.
    const out = await put({ data: { class: other, potions: { [p.id]: 2 } } });
    expect(out.status).toBe(400);
    expect(out.body).toMatchObject({ code: "potionNotForClass" });
    expect(await stored()).toMatchObject({ class: has, potions: { [p.id]: 1 } });
    // Keeping the count goes through.
    expect((await put({ data: { class: other, potions: { [p.id]: 1 } } })).status).toBe(200);
    expect(await stored()).toMatchObject({ class: other, potions: { [p.id]: 1 } });
  });

  it.skipIf(!classPotion)("refuses a raise for a character without a class, for the DM too, and lets a potion for every class rise", async () => {
    const p = classPotion!;
    await setData({ class: null, potions: {} });
    expect(await put({ data: { potions: { [p.id]: 1 } } })).toMatchObject({ status: 400, body: refusal(p) });
    as(dm);
    expect(await put({ data: { potions: { [p.id]: 1 } } })).toMatchObject({ status: 400, body: { code: "potionNotForClass" } });
    if (everyClass) expect((await put({ data: { potions: { [everyClass.id]: 1 } } })).status).toBe(200);
    expect((await stored()).potions ?? {}).not.toHaveProperty(p.id);
  });
});
