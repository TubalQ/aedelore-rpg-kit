import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PotionsDefinition } from "@/lib/domain/potions";

// A save of an existing character may not raise a potion count past its
// cap, for the owner and the DM alike. A count already above a cap lowered
// since may stay or go down, and never blocks the other potions. Same setup as
// the other *.db.test.ts files.

const url = process.env.TEST_DATABASE_URL;

const potions: PotionsDefinition = {
  potions: [
    { id: "adrenaline", name: "Adrenaline", effect: "+3.", start: 1, max: 0 },
    { id: "elixir", name: "Elixir", labelSv: "Elixir sv", effect: "Arcana.", start: 0, max: 2 },
  ],
};

describe.skipIf(!url)("potion caps on a character save (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql, eq } = await import("drizzle-orm");
  const { users, campaigns, characters } = await import("@/lib/db/schema");
  const { updateCharacter } = await import("./characters");
  const { getRules } = await import("@/lib/domain/rules");

  let release: () => Promise<void> = async () => {};
  let owner: string;
  let dm: string;
  let hero: number;
  let campaignId: number;

  // In a campaign only the DM sets the counts with a save: the owner's saves
  // run with the character outside the campaign, the DM's inside it.
  const save = async (who: string, updates: Parameters<typeof updateCharacter>[2]) => {
    await db.update(characters).set({ campaignId: who === owner ? null : campaignId }).where(eq(characters.id, hero));
    return updateCharacter(hero, who, updates);
  };

  const stored = async (): Promise<unknown> =>
    ((await db.select({ data: characters.data }).from(characters).where(eq(characters.id, hero)))[0]?.data as { potions?: unknown }).potions;

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
    const [{ count }] = Array.from(await db.execute(sql`SELECT count(*)::int AS count FROM characters`)) as { count: number }[];
    if (count > 0) throw new Error("TEST_DATABASE_URL must point at an empty throwaway database");
  }, 600_000);

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, campaign_players, characters RESTART IDENTITY CASCADE`);
    [{ id: owner }, { id: dm }] = await db.insert(users).values([{ name: "P" }, { name: "DM" }]).returning({ id: users.id });
    [{ id: campaignId }] = await db.insert(campaigns).values({ userId: dm, name: "Test" }).returning({ id: campaigns.id });
    // Holds 4 elixirs from before the cap was lowered to 2.
    [{ id: hero }] = await db
      .insert(characters)
      .values({ userId: owner, campaignId, name: "Hero", data: { potions: { adrenaline: 1, elixir: 4 } } })
      .returning({ id: characters.id });
  });

  afterAll(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, campaign_players, characters RESTART IDENTITY CASCADE`);
    await release();
  });

  it("lets the other potions and a step down through while a count is above a lowered cap", async () => {
    expect(await save(owner, { data: { potions: { adrenaline: 0, elixir: 4 } }, potions })).toMatchObject({ ok: true });
    expect(await save(owner, { data: { potions: { adrenaline: 0, elixir: 3 } }, potions })).toMatchObject({ ok: true });
    expect(await stored()).toEqual({ adrenaline: 0, elixir: 3 });
  });

  it("refuses a count that rises past the cap, for the owner and the DM, and saves nothing", async () => {
    await db.update(characters).set({ data: { potions: { elixir: 1 } } }).where(eq(characters.id, hero));
    for (const who of [owner, dm]) {
      expect(await save(who, { data: { potions: { elixir: 3 } }, potions })).toEqual({
        ok: false,
        reason: "potion_over_max",
        field: "potions",
        potion: "Elixir",
        potionSv: "Elixir sv",
        max: 2,
      });
    }
    expect(await stored()).toEqual({ elixir: 1 });
    expect(await save(dm, { data: { potions: { elixir: 2 } }, potions })).toMatchObject({ ok: true });
  });

  it("stops a count merged with a change made meanwhile at the cap, and writes the other potions", async () => {
    // The sheet's copy had 1 elixir; a purchase meanwhile made it 2 (the cap).
    await db.update(characters).set({ data: { potions: { adrenaline: 1, elixir: 2 } } }).where(eq(characters.id, hero));
    // As the PUT route calls it: with the live rules, which carry the caps into the merge.
    const out = await save(owner, { data: { potions: { adrenaline: 0, elixir: 2 } }, base: { potions: { adrenaline: 1, elixir: 1 } }, potions, rules: getRules() });
    expect(out).toMatchObject({ ok: true, conflicts: [] });
    expect(await stored()).toEqual({ adrenaline: 0, elixir: 2 });
  });

  it("checks the cap on the merged count: a merge without the rules' bounds that passes it is refused", async () => {
    // The sheet's copy had 1 elixir and adds one; a purchase meanwhile made it 2 (the cap).
    await db.update(characters).set({ data: { potions: { elixir: 2 } } }).where(eq(characters.id, hero));
    // As sent (2) the count is within the cap; merged on top of the purchase it is 3.
    const out = await save(owner, { data: { potions: { elixir: 2 } }, base: { potions: { elixir: 1 } }, potions });
    expect(out).toMatchObject({ ok: false, reason: "potion_over_max", max: 2 });
    expect(await stored()).toEqual({ elixir: 2 });
  });

  it("refuses a count past the cap without a base, and applies no cap without the potions given", async () => {
    await db.update(characters).set({ data: { potions: { elixir: 1 } } }).where(eq(characters.id, hero));
    expect(await save(owner, { data: { potions: { elixir: 3 } }, potions })).toMatchObject({ ok: false, reason: "potion_over_max", max: 2 });
    // Without the potions given, the live ones apply: the bundled game has no elixir, so 3 is within what a count holds.
    expect(await save(owner, { data: { potions: { elixir: 3 } } })).toMatchObject({ ok: true });
  });
});
