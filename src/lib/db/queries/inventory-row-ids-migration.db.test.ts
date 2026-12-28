import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PACK_ROW_ID_PATTERN } from "@/lib/schemas/character";

// drizzle/_inventory_row_ids gives every pack row
// without a well-formed unique id a fresh one. The migration has already run
// on the empty test database, where it changes nothing; this runs its SQL
// again on characters with every kind of pack. Same setup as the other
// *.db.test.ts files.

const url = process.env.TEST_DATABASE_URL;

const dir = join(process.cwd(), "drizzle");
const journal = JSON.parse(readFileSync(join(dir, "meta", "_journal.json"), "utf8")) as { entries: { tag: string }[] };
const tag = journal.entries.find((e) => e.tag.endsWith("_inventory_row_ids"))?.tag;
if (!tag) throw new Error("no migration _inventory_row_ids in the journal");
const migration = readFileSync(join(dir, `${tag}.sql`), "utf8");

const VALID = "0123456789ab";
const REF = { kind: "weapon", name: "Sword" };
/** Character A's pack: no id, a valid id, a malformed id, a duplicate of the valid id, a number, and a gear row with an unknown key. */
const PACK_A = [
  { name: "Rope", description: "", quantity: 1 },
  { name: "Torch", description: "Dry", quantity: 3, id: VALID },
  { name: "Chalk", description: "", quantity: 2, id: "XYZ" },
  { name: "Torch", description: "Wet", quantity: 1, id: VALID },
  5,
  { name: "Sword", description: "", quantity: 1, ref: REF, future: { x: 1 } },
];
const CAP = 4194304;

describe.skipIf(!url)("inventory row ids migration (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql } = await import("drizzle-orm");
  const { CharacterDataSchema } = await import("@/lib/schemas/character");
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

  type Stored = { data: Record<string, unknown>; text: string; updated: string; bytes: number; size: number };
  const stored = async (id: number): Promise<Stored> => {
    const [row] = Array.from(
      await db.execute(
        sql`SELECT data, data::text AS text, updated_at::text AS updated, data_bytes AS bytes, octet_length(data::text) AS size FROM characters WHERE id = ${id}`,
      ),
    ) as Stored[];
    return row;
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
  const packOf = async (id: number): Promise<unknown[]> => {
    const inv = (await stored(id)).data.inventory;
    if (!Array.isArray(inv)) throw new Error(`character ${id} has no pack`);
    return inv;
  };
  const idsOf = (pack: unknown[]): unknown[] => pack.flatMap((r) => (typeof r === "object" && r !== null && "id" in r ? [r.id] : []));

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
    const [{ n }] = Array.from(await db.execute(sql`SELECT count(*) AS n FROM characters`)) as { n: string | number }[];
    if (Number(n) > 0) throw new Error("TEST_DATABASE_URL must point at an empty throwaway database");
  }, 600_000);
  beforeEach(async () => {
    notices.length = 0;
    await db.execute(sql`TRUNCATE users, campaigns, characters RESTART IDENTITY CASCADE`);
    [{ id: userId }] = Array.from(await db.execute(sql`INSERT INTO users (name, email) VALUES ('p', 'p@example.org') RETURNING id`)) as { id: string }[];
  });
  afterAll(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters RESTART IDENTITY CASCADE`);
    await release();
  });

  it("gives every object row a unique id, keeps the first valid one, and leaves the rest of the data as it was", async () => {
    const a = await seed({ inventory: PACK_A, hp: 7 });
    const b = await seed({ inventory: "not a list", hp: 3 });
    const c = await seed({ hp: 2 });
    const d = await seed({ inventory: [{ name: "Lantern", description: "", quantity: 1 }] }, true);
    const before = { a: await stored(a), b: await stored(b), c: await stored(c), d: await stored(d) };

    await runMigration();

    const pack = await packOf(a);
    expect(pack).toHaveLength(PACK_A.length);
    const ids = idsOf(pack);
    expect(ids).toHaveLength(5);
    for (const id of ids) expect(id).toMatch(PACK_ROW_ID_PATTERN);
    expect(new Set(ids).size).toBe(5);
    // Order and every other field as before; the first valid id kept, the duplicate and the malformed one replaced.
    expect(pack[1]).toEqual(PACK_A[1]);
    expect(pack[0]).toEqual({ ...(PACK_A[0] as object), id: expect.stringMatching(PACK_ROW_ID_PATTERN) });
    expect(pack[2]).toEqual({ ...(PACK_A[2] as object), id: expect.not.stringMatching(/^XYZ$/) });
    expect(pack[3]).toEqual({ ...(PACK_A[3] as object), id: expect.not.stringMatching(new RegExp(`^${VALID}$`)) });
    expect(pack[4]).toBe(5);
    expect(pack[5]).toEqual({ ...(PACK_A[5] as object), id: expect.stringMatching(PACK_ROW_ID_PATTERN) });
    const after = await stored(a);
    expect(after.data.hp).toBe(7);
    expect(after.updated).toBe(before.a.updated);
    // data_bytes follows the new data.
    expect(after.bytes).toBe(after.size);
    expect(after.bytes).toBeGreaterThan(before.a.bytes);

    // No list, no pack: not written at all.
    expect(await stored(b)).toEqual(before.b);
    expect(await stored(c)).toEqual(before.c);
    // A trashed character can be restored, so it gets ids too.
    expect(idsOf(await packOf(d))).toEqual([expect.stringMatching(PACK_ROW_ID_PATTERN)]);
    expect((await stored(d)).updated).toBe(before.d.updated);

    expect(notices).toContain("data: inventory row ids: 5 rows in 2 characters given an id");
  });

  it("leaves a pack that already has unique ids byte-identical, and a second run changes nothing", async () => {
    const done = await seed({ inventory: [{ name: "Rope", description: "", quantity: 1, id: "aaaaaaaaaaaa" }, "x", { name: "Torch", id: "bbbbbbbbbbbb" }] });
    const todo = await seed({ inventory: PACK_A });
    const doneBefore = await stored(done);

    await runMigration();
    expect(await stored(done)).toEqual(doneBefore);
    const once = await stored(todo);

    notices.length = 0;
    await runMigration();
    expect(await stored(todo)).toEqual(once);
    expect(notices).toContain("data: inventory row ids: 0 rows in 0 characters given an id");

    // The sheet reads the ids.
    const read = CharacterDataSchema.parse(once.data).inventory;
    expect(read.map((r) => r.id)).toEqual(idsOf(await packOf(todo)));
    expect(read.every((r) => r.id !== undefined)).toBe(true);
  });

  it("works on the newest version of a row a live save changed while the migration waited for its lock", async () => {
    const id = await seed({ inventory: [{ name: "Rope", description: "", quantity: 1 }] });
    const live = postgres(url, { max: 1 });
    try {
      let migrated: Promise<void> = Promise.resolve();
      await live.begin(async (tx) => {
        await tx`SELECT id FROM characters WHERE id = ${id} FOR UPDATE`;
        migrated = runMigration();
        // The migration now waits for the lock.
        await new Promise((r) => setTimeout(r, 500));
        // Waiting for this transaction's lock, not for another test file's.
        const [{ pid }] = await tx`SELECT pg_backend_pid() AS pid`;
        const [{ waiting }] = Array.from(
          await db.execute(sql`SELECT count(*)::int AS waiting FROM pg_stat_activity WHERE ${pid}::int = ANY (pg_blocking_pids(pid))`),
        ) as { waiting: number }[];
        expect(waiting).toBe(1);
        const next = { inventory: [{ name: "Rope", description: "", quantity: 1 }, { name: "Torch", description: "", quantity: 2 }], hp: 4 };
        // Sent as text: postgres.js would encode a string bound as jsonb once more.
        await tx`UPDATE characters SET data = ${JSON.stringify(next)}::text::jsonb WHERE id = ${id}`;
      });
      await migrated;
    } finally {
      await live.end();
    }
    const after = await stored(id);
    expect(after.data.hp).toBe(4);
    const pack = await packOf(id);
    expect(pack.map((r) => (r as { name: string }).name)).toEqual(["Rope", "Torch"]);
    expect(new Set(idsOf(pack)).size).toBe(2);
    expect(notices).toContain("data: inventory row ids: 2 rows in 1 characters given an id");
  });

  it("leaves a character whose data would go over the size cap as it is, and says so", async () => {
    const id = await seed({ inventory: [{ name: "Rope", description: "", quantity: 1 }], filler: "" });
    // Fill the data to a few bytes under the cap: the id does not fit.
    const { size } = await stored(id);
    await db.execute(sql`UPDATE characters SET data = jsonb_set(data, '{filler}', to_jsonb(repeat('x', ${CAP - 5 - size}))) WHERE id = ${id}`);
    const before = await stored(id);
    expect(before.size).toBe(CAP - 5);
    const small = await seed({ inventory: [{ name: "Torch" }] });

    await runMigration();
    expect(await stored(id)).toEqual(before);
    expect(idsOf(await packOf(small))).toHaveLength(1);
    expect(notices).toContain("data: inventory row ids: 1 rows in 1 characters given an id");
    expect(notices).toContain("data: inventory row ids: 1 characters left without, their data would go over the size cap");
  });
});
