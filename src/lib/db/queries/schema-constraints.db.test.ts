import { beforeAll, beforeEach, afterAll, describe, expect, it } from "vitest";

// The database holds the enum columns to the Zod enums (CHECK), so a row the
// schemas cannot read never gets stored. It also holds what the code
// keeps for XP, session numbers and the size of the rules data, and the code's
// own writes stay inside it. Runs against an empty throwaway database built
// with `drizzle-kit migrate`, skipped unless TEST_DATABASE_URL is set.

const url = process.env.TEST_DATABASE_URL;

/** The Postgres error code and constraint of a failed query (drizzle puts the driver error in `cause`). */
function pgError(err: unknown): { code?: string; constraint?: string } {
  for (let e: unknown = err, depth = 0; e && depth < 3; depth++) {
    const { code, constraint_name } = e as { code?: unknown; constraint_name?: unknown };
    if (typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)) {
      return { code, constraint: typeof constraint_name === "string" ? constraint_name : undefined };
    }
    e = (e as { cause?: unknown }).cause;
  }
  return {};
}

async function failure(run: () => Promise<unknown>): Promise<{ code?: string; constraint?: string }> {
  try {
    await run();
  } catch (err) {
    return pgError(err);
  }
  throw new Error("expected the query to fail");
}

describe.skipIf(!url)("schema constraints (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql } = await import("drizzle-orm");
  const { users, campaigns, campaignItems, characters, gameSessions, systemData } = await import("@/lib/db/schema");
  const { eq } = await import("drizzle-orm");
  const chars = await import("./characters");
  const { STASH_KINDS } = await import("@/lib/schemas/stash");
  const { SESSION_STATUSES } = await import("@/lib/schemas/session");

  let dm: string;
  let campaignId: number;
  let release: () => Promise<void> = async () => {};

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
    const [{ n }] = Array.from(await db.execute(sql`SELECT count(*)::int AS n FROM characters`)) as { n: number }[];
    if (n > 0) throw new Error("TEST_DATABASE_URL must point at an empty throwaway database");
  }, 600_000);

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions, system_data RESTART IDENTITY CASCADE`);
    [{ id: dm }] = await db.insert(users).values({ name: "DM" }).returning({ id: users.id });
    [{ id: campaignId }] = await db.insert(campaigns).values({ userId: dm, name: "Test" }).returning({ id: campaigns.id });
  });

  afterAll(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions, system_data RESTART IDENTITY CASCADE`);
    await release();
  });

  it("takes every stash kind and refuses any other", async () => {
    for (const kind of STASH_KINDS) {
      await db.insert(campaignItems).values({ campaignId, kind, data: {} });
    }
    const refused = await failure(() =>
      db.execute(sql`INSERT INTO campaign_items (campaign_id, kind, data) VALUES (${campaignId}, 'scroll', '{}')`),
    );
    expect(refused).toEqual({ code: "23514", constraint: "campaign_items_kind_check" });
  });

  it("takes every session status and refuses any other", async () => {
    for (const [i, status] of SESSION_STATUSES.entries()) {
      await db.insert(gameSessions).values({ campaignId, userId: dm, sessionNumber: i + 1, status, data: {} });
    }
    // The column default is one of them too.
    const [{ id, status }] = await db
      .insert(gameSessions)
      .values({ campaignId, userId: dm, sessionNumber: 99, data: {} })
      .returning({ id: gameSessions.id, status: gameSessions.status });
    expect(SESSION_STATUSES).toContain(status);
    const refused = await failure(() => db.execute(sql`UPDATE game_sessions SET status = 'archived' WHERE id = ${id}`));
    expect(refused).toEqual({ code: "23514", constraint: "game_sessions_status_check" });
  });

  it("refuses spent XP above the XP given, or below 0", async () => {
    const [{ id }] = await db.insert(characters).values({ userId: dm, campaignId, name: "Mira", data: {}, xp: 30, xpSpent: 20 }).returning({ id: characters.id });
    for (const set of [sql`xp_spent = 31`, sql`xp = 19`, sql`xp = -1, xp_spent = -1`]) {
      expect(await failure(() => db.execute(sql`UPDATE characters SET ${set} WHERE id = ${id}`))).toEqual({ code: "23514", constraint: "characters_xp_check" });
    }
    // The DM's XP actions stay inside it: taking more than is left stops at
    // what is spent, and a reset takes both to 0.
    expect(await chars.dmGiveXp(id, dm, campaignId, -100)).toMatchObject({ xp: 20, xpSpent: 20 });
    expect(await chars.dmResetXp(id, dm, campaignId)).toMatchObject({ xp: 0, xpSpent: 0 });
    const [row] = await db.select({ xp: characters.xp, xpSpent: characters.xpSpent }).from(characters).where(eq(characters.id, id));
    expect(row).toEqual({ xp: 0, xpSpent: 0 });
  });

  it("refuses a session number below 1", async () => {
    for (const n of [0, -1]) {
      expect(
        await failure(() => db.execute(sql`INSERT INTO game_sessions (campaign_id, user_id, session_number, data) VALUES (${campaignId}, ${dm}, ${n}, '{}')`)),
      ).toEqual({ code: "23514", constraint: "game_sessions_session_number_check" });
    }
  });

  it("refuses a rules kind over 4 MB, whatever its name", async () => {
    const big = { text: "x".repeat(4 * 1024 * 1024) };
    expect(await failure(() => db.insert(systemData).values({ system: "test", kind: "anyNewKind", data: big }))).toEqual({
      code: "23514",
      constraint: "system_data_data_size",
    });
    // A new kind needs no migration.
    await db.insert(systemData).values({ system: "test", kind: "anyNewKind", data: { text: "small" } });
  });
});
