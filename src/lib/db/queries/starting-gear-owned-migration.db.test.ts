import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// drizzle/_starting_gear_owned marks the existing
// characters' worn starting gear as their own, read by name from the classes
// and races rows of system_data. The migration has already run on the empty
// test database, where it marks nothing; this runs its SQL again on rows made
// up for it (engine logic: the names here are no game's). Same setup as the
// other *.db.test.ts files.

const url = process.env.TEST_DATABASE_URL;

const dir = join(process.cwd(), "drizzle");
const journal = JSON.parse(readFileSync(join(dir, "meta", "_journal.json"), "utf8")) as { entries: { tag: string }[] };
const tag = journal.entries.find((e) => e.tag.endsWith("_starting_gear_owned"))?.tag;
if (!tag) throw new Error("no migration _starting_gear_owned in the journal");
const migration = readFileSync(join(dir, `${tag}.sql`), "utf8");

const CLASSES = {
  names: ["Knight", "Monk"],
  data: {
    Knight: { startingEquipment: { weapon: "Sword", armor: { chest: "Mail", legs: "Greaves" }, shield: "Buckler" } },
    Monk: { startingEquipment: { weapon: "Staff" } },
  },
};
const RACES = { names: ["Elf", "Gnome"], data: { Elf: { startingEquipment: { weapon: "Bow" } }, Gnome: { startingEquipment: { weapon: "Sword" } } } };

const weapon = (name: string, over: Record<string, unknown> = {}): Record<string, unknown> => ({ name, damage: "1d6", bonus: "+0", range: "1", break: 0, ...over });
const armor = (name: string, bodypart: string, over: Record<string, unknown> = {}): Record<string, unknown> => ({
  name,
  bodypart,
  ac: 1,
  hp: 5,
  maxHp: 5,
  disadvantage: null,
  ...over,
});
const shield = (name: string, over: Record<string, unknown> = {}): Record<string, unknown> => ({ name, ac: 1, hp: 5, maxHp: 5, damage: "", disadvantage: null, ...over });

describe.skipIf(!url)("starting gear owned migration (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql } = await import("drizzle-orm");
  const { default: postgres } = await import("postgres");
  let release: () => Promise<void> = async () => {};

  const notices: string[] = [];
  const runMigration = async (): Promise<void> => {
    const client = postgres(url, { max: 1, onnotice: (n) => notices.push(String(n.message)) });
    try {
      for (const stmt of migration.split("--> statement-breakpoint")) {
        if (stmt.trim()) await client.unsafe(stmt);
      }
    } finally {
      await client.end();
    }
  };

  let userId = "";
  const seed = async (data: unknown, trashed = false): Promise<number> => {
    const [{ id }] = Array.from(
      await db.execute(
        sql`INSERT INTO characters (user_id, name, data, deleted_at, updated_at)
            VALUES (${userId}, ${`c${Math.random()}`}, ${JSON.stringify(data)}::jsonb, ${trashed ? sql`now()` : null}, '2026-01-01 00:00:00')
            RETURNING id`,
      ),
    ) as { id: number }[];
    return id;
  };
  const stored = async (id: number): Promise<{ data: Record<string, unknown>; updated: string }> =>
    (Array.from(await db.execute(sql`SELECT data, updated_at::text AS updated FROM characters WHERE id = ${id}`)) as { data: Record<string, unknown>; updated: string }[])[0];
  const insertKinds = async (system = "testsys"): Promise<void> => {
    await db.execute(sql`INSERT INTO system_data (system, kind, data) VALUES (${system}, 'classes', ${JSON.stringify(CLASSES)}::jsonb), (${system}, 'races', ${JSON.stringify(RACES)}::jsonb)`);
  };
  const owned = (list: unknown): unknown[] => (Array.isArray(list) ? list.map((p) => (p as Record<string, unknown>).owned ?? null) : []);
  const starting = (list: unknown): unknown[] => (Array.isArray(list) ? list.map((p) => (p as Record<string, unknown>).starting ?? null) : []);

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
    const [{ n }] = Array.from(await db.execute(sql`SELECT count(*) AS n FROM characters`)) as { n: string | number }[];
    if (Number(n) > 0) throw new Error("TEST_DATABASE_URL must point at an empty throwaway database");
  }, 600_000);
  beforeEach(async () => {
    notices.length = 0;
    await db.execute(sql`TRUNCATE users, campaigns, characters, system_data RESTART IDENTITY CASCADE`);
    [{ id: userId }] = Array.from(await db.execute(sql`INSERT INTO users (name, email) VALUES ('p', 'p@example.org') RETURNING id`)) as { id: string }[];
  });
  afterAll(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, system_data RESTART IDENTITY CASCADE`);
    await release();
  });

  it("marks the class's and the race's worn starting gear, once per piece, and leaves the rest", async () => {
    await insertKinds();
    const id = await seed({
      race: "Elf",
      class: "Knight",
      equippedWeapons: [weapon("Sword"), weapon("Sword"), weapon("Bow"), weapon("Axe"), weapon("Bow (DM)", { stashId: 3 })],
      equippedArmor: [armor("Mail", "chest"), armor("Greaves", "head"), armor("Greaves", "legs", { hp: 2, future: 1 })],
      equippedShield: shield("Buckler"),
      inventory: [{ name: "Rope", description: "", quantity: 1 }],
    });
    const trashed = await seed({ race: "Elf", class: "Monk", equippedWeapons: [weapon("Staff"), weapon("Bow")] }, true);
    await runMigration();
    const { data, updated } = await stored(id);
    expect(owned(data.equippedWeapons)).toEqual([true, null, true, null, null]);
    expect(owned(data.equippedArmor)).toEqual([true, null, true]);
    // Marked as starting gear too, so a new race or class takes it back.
    expect(starting(data.equippedWeapons)).toEqual([true, null, true, null, null]);
    expect(starting(data.equippedArmor)).toEqual([true, null, true]);
    expect((data.equippedShield as Record<string, unknown>).starting).toBe(true);
    expect((data.equippedArmor as Record<string, unknown>[])[2]).toMatchObject({ hp: 2, future: 1 });
    expect((data.equippedShield as Record<string, unknown>).owned).toBe(true);
    expect(data.inventory).toEqual([{ name: "Rope", description: "", quantity: 1 }]);
    expect(updated).toBe("2026-01-01 00:00:00");
    expect(owned((await stored(trashed)).data.equippedWeapons)).toEqual([true, true]);
    expect(notices).toContain("data: starting gear owned: 7 pieces in 2 characters marked as their own");

    // A second run marks nothing.
    notices.length = 0;
    await runMigration();
    expect(owned((await stored(id)).data.equippedWeapons)).toEqual([true, null, true, null, null]);
    expect(notices).toContain("data: starting gear owned: 0 pieces in 0 characters marked as their own");
  });

  it("counts a piece marked already, gives a race's weapon that is the class's once, and marks no shield of another name", async () => {
    await insertKinds();
    const id = await seed({
      race: "Gnome",
      class: "Knight",
      equippedWeapons: [weapon("Sword", { owned: true }), weapon("Sword")],
      equippedShield: shield("Tower"),
    });
    await runMigration();
    const { data } = await stored(id);
    expect(owned(data.equippedWeapons)).toEqual([true, null]);
    // The one owned already was bought: it stays bought, not starting gear.
    expect(starting(data.equippedWeapons)).toEqual([null, null]);
    expect((data.equippedShield as Record<string, unknown>).owned).toBeUndefined();
  });

  it("during a wildshape marks the weapons it put aside, not the form's attack", async () => {
    await insertKinds();
    const id = await seed({
      race: "Elf",
      class: "Monk",
      equippedWeapons: [weapon("Staff")],
      transformState: { active: "bear", charges: 1, maxCharges: 2, originalData: { hp: 4, maxHp: 4, equippedWeapons: [weapon("Staff"), weapon("Bow")] } },
    });
    await runMigration();
    const { data } = await stored(id);
    expect(owned(data.equippedWeapons)).toEqual([null]);
    const aside = (data.transformState as { originalData: { equippedWeapons: unknown } }).originalData.equippedWeapons;
    expect(owned(aside)).toEqual([true, true]);
  });

  it("marks just what computeStartingEquipment gives, for every race and class of the bundled system", async () => {
    const { activeSystem } = await import("@/systems");
    const { computeStartingEquipment } = await import("@/lib/domain/starting-data");
    await db.execute(sql`INSERT INTO system_data (system, kind, data) VALUES
      ('bundled', 'classes', ${JSON.stringify(activeSystem.classes)}::jsonb), ('bundled', 'races', ${JSON.stringify(activeSystem.races)}::jsonb)`);
    const unmarked = <T extends { owned?: true; starting?: true }>(p: T): Omit<T, "owned" | "starting"> => {
      const { owned: _owned, starting: _starting, ...rest } = p;
      return rest;
    };
    const made: { id: number; gear: ReturnType<typeof computeStartingEquipment> }[] = [];
    for (const cls of activeSystem.classes.names) {
      for (const race of activeSystem.races.names) {
        const gear = computeStartingEquipment(cls, race);
        const old = {
          equippedWeapons: gear.equippedWeapons.map(unmarked),
          equippedArmor: gear.equippedArmor.map(unmarked),
          equippedShield: gear.equippedShield ? unmarked(gear.equippedShield) : null,
        };
        made.push({ id: await seed({ race, class: cls, ...old }), gear });
      }
    }
    await runMigration();
    for (const { id, gear } of made) {
      const { data } = await stored(id);
      expect({ equippedWeapons: data.equippedWeapons, equippedArmor: data.equippedArmor, equippedShield: data.equippedShield }).toEqual(gear);
    }
  });

  it("leaves a class the data does not have, and marks nothing without one system with classes", async () => {
    await insertKinds();
    const unknown = await seed({ class: "Bard", equippedWeapons: [weapon("Sword")] });
    await runMigration();
    expect(owned((await stored(unknown)).data.equippedWeapons)).toEqual([null]);

    await insertKinds("othersys");
    const id = await seed({ class: "Knight", equippedWeapons: [weapon("Sword")] });
    notices.length = 0;
    await runMigration();
    expect(owned((await stored(id)).data.equippedWeapons)).toEqual([null]);
    expect(notices).toContain("data: starting gear owned: 2 systems with a classes row, nothing marked");
  });
});
