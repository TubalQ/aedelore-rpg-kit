import { inspect } from "node:util";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// Against a real Postgres: the errors drizzle-orm and postgres.js throw
// for a refused row carry the row's values (in Drizzle's message and in
// Postgres' detail), and what is logged of them carries none. Same setup as
// the other *.db.test.ts files: an empty throwaway database with the schema.

const url = process.env.TEST_DATABASE_URL;
const SECRET = "the duke is the traitor";

async function thrown(run: () => Promise<unknown>): Promise<unknown> {
  try {
    await run();
  } catch (err) {
    return err;
  }
  throw new Error("expected the query to fail");
}

describe.skipIf(!url)("what is logged of a database error (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql } = await import("drizzle-orm");
  const { users, characters } = await import("@/lib/db/schema");
  const { loggableError } = await import("./loggable-error");
  let release: () => Promise<void> = async () => {};
  let player: string;

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
    const [{ n }] = Array.from(await db.execute(sql`SELECT count(*)::int AS n FROM characters`)) as { n: number }[];
    if (n > 0) throw new Error("TEST_DATABASE_URL must point at an empty throwaway database");
  }, 600_000);

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE users, characters RESTART IDENTITY CASCADE`);
    [{ id: player }] = await db.insert(users).values({ name: "Player" }).returning({ id: users.id });
  });

  afterAll(async () => {
    await db.execute(sql`TRUNCATE users, characters RESTART IDENTITY CASCADE`);
    await release();
  });

  it("logs a refused row by its constraint, without the row", async () => {
    const err = await thrown(() =>
      db.insert(characters).values({ userId: player, name: "Mira", data: { notes: SECRET }, xp: 10, xpSpent: 20 }),
    );
    // What would have been logged before: the values are in the error.
    expect(inspect(err, { depth: 5 })).toContain(SECRET);

    const logged = loggableError(err);
    expect(logged).toMatchObject({ code: "23514", constraint: "characters_xp_check", table: "characters" });
    expect(inspect(logged, { depth: 5 })).not.toContain(SECRET);
  });

  it("logs a value Postgres could not read without the value", async () => {
    const err = await thrown(() => db.execute(sql`SELECT ${SECRET}::int`));
    const logged = loggableError(err);
    expect(logged).toMatchObject({ code: "22P02" });
    expect(inspect(logged, { depth: 5 })).not.toContain(SECRET);
  });
});
