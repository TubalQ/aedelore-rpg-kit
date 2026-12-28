import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { RulesDefinition } from "@/systems/types";

// A rest is worked out on the stored row under a row lock, by the
// owner or the campaign's DM only, and a refused one saves nothing. Same
// setup as the other *.db.test.ts files.

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("rest (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql, eq } = await import("drizzle-orm");
  const { users, campaigns, characters } = await import("@/lib/db/schema");
  const { restCharacter } = await import("./characters");
  const { SYSTEMS } = await import("@/systems");

  const rules: RulesDefinition = {
    ...SYSTEMS.example.rules,
    willpower: { min: 0, max: 3, start: 3, longRestGain: 1 },
    rest: {
      short: { hpDice: "1D6", hpFull: false, arcanaGain: 2, arcanaFull: false, weakenedDown: 1, weakenedClear: false, refillTransforms: false },
      long: { hpDice: "", hpFull: true, arcanaGain: 0, arcanaFull: true, weakenedDown: 0, weakenedClear: true, refillTransforms: true },
      bleedingBlocks: true,
    },
  };
  const game = { rules, transformsFor: () => undefined };
  const five = () => 5;
  let release: () => Promise<void> = async () => {};
  let owner: string;
  let dm: string;
  let stranger: string;
  let hero: number;

  const stored = async () => (await db.select({ data: characters.data }).from(characters).where(eq(characters.id, hero)))[0]?.data as Record<string, unknown>;

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
    const [{ count }] = Array.from(await db.execute(sql`SELECT count(*)::int AS count FROM characters`)) as { count: number }[];
    if (count > 0) throw new Error("TEST_DATABASE_URL must point at an empty throwaway database");
  }, 600_000);

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, campaign_players, characters RESTART IDENTITY CASCADE`);
    [{ id: owner }, { id: dm }, { id: stranger }] = await db.insert(users).values([{ name: "P" }, { name: "DM" }, { name: "S" }]).returning({ id: users.id });
    const [{ id: campaignId }] = await db.insert(campaigns).values({ userId: dm, name: "Test" }).returning({ id: campaigns.id });
    [{ id: hero }] = await db
      .insert(characters)
      .values({ userId: owner, campaignId, name: "Hero", data: { hp: 5, maxHp: 14, arcana: 3, maxArcana: 16, weakened: 3, willpower: 1, food: 6, gold: 12 } })
      .returning({ id: characters.id });
  });

  afterAll(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, campaign_players, characters RESTART IDENTITY CASCADE`);
    await release();
  });

  it("gives the owner a short rest with the roll, and keeps the rest of the sheet", async () => {
    const res = await restCharacter(hero, owner, "short", game, five);
    expect(res).toMatchObject({ ok: true, changes: [{ field: "hp", from: 5, to: 10, rolled: 5 }, { field: "arcana", to: 5 }, { field: "weakened", to: 2 }] });
    expect(await stored()).toMatchObject({ hp: 10, arcana: 5, weakened: 2, willpower: 1, food: 6, gold: 12 });
  });

  it("lets the campaign's DM give a long rest, and no one else", async () => {
    expect(await restCharacter(hero, stranger, "long", game, five)).toEqual({ ok: false, reason: "not_found" });
    const res = await restCharacter(hero, dm, "long", game, five);
    expect(res.ok && res.character.viewerIsDm).toBe(true);
    expect(await stored()).toMatchObject({ hp: 14, arcana: 16, weakened: 0, willpower: 2 });
  });

  it("saves nothing when the character bleeds, and has no rest in a game without one", async () => {
    await db.update(characters).set({ data: { hp: 5, maxHp: 14, bleed: 2 } }).where(eq(characters.id, hero));
    expect(await restCharacter(hero, owner, "long", game, five)).toEqual({ ok: false, reason: "refused", refusal: "bleeding" });
    expect(await stored()).toEqual({ hp: 5, maxHp: 14, bleed: 2 });
    expect(await restCharacter(hero, owner, "long", { ...game, rules: { ...rules, rest: undefined } }, five)).toEqual({ ok: false, reason: "no_rest" });
  });

  it("counts two rests at the same time one after the other, never past the max", async () => {
    await Promise.all([restCharacter(hero, owner, "short", game, five), restCharacter(hero, owner, "short", game, five)]);
    expect(await stored()).toMatchObject({ hp: 14, arcana: 7, weakened: 1 });
  });
});
