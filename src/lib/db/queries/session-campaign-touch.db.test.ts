import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// A session save bumps its campaign's updatedAt (which orders the campaign
// list) at most every CAMPAIGN_TOUCH_INTERVAL_MS: every write to campaigns
// notifies all open tabs of the campaign. Same setup as the other
// *.db.test.ts files.

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("a session save and its campaign's updatedAt (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql } = await import("drizzle-orm");
  const { users, campaigns } = await import("@/lib/db/schema");
  const sessions = await import("./sessions");

  let release: () => Promise<void> = async () => {};
  let dm: string;
  let campaignId: number;
  let sessionId: number;

  /** The campaign row's version: xmin changes with every write to the row, even one that changes no value. */
  async function campaignVersion(): Promise<{ xmin: string; updatedAt: Date }> {
    const [row] = Array.from(
      await db.execute(sql`SELECT xmin::text AS xmin, updated_at FROM campaigns WHERE id = ${campaignId}`),
    ) as { xmin: string; updated_at: string | Date }[];
    return { xmin: row.xmin, updatedAt: new Date(row.updated_at) };
  }
  const save = async (notes: string) => {
    if (!(await sessions.updateSession(sessionId, dm, { data: { hook: notes } }))) throw new Error("not saved");
  };

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
    const [{ count }] = Array.from(await db.execute(sql`SELECT count(*)::int AS count FROM characters`)) as { count: number }[];
    if (count > 0) throw new Error("TEST_DATABASE_URL must point at an empty throwaway database");
  }, 600_000);

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items RESTART IDENTITY CASCADE`);
    [{ id: dm }] = await db.insert(users).values([{ name: "DM" }]).returning({ id: users.id });
    [{ id: campaignId }] = await db.insert(campaigns).values({ userId: dm, name: "Test" }).returning({ id: campaigns.id });
    sessionId = (await sessions.createSession(dm, campaignId, {}, { started: true }))!.id;
    // The campaign was last touched an hour ago.
    await db.execute(sql`UPDATE campaigns SET updated_at = updated_at - interval '1 hour' WHERE id = ${campaignId}`);
  });

  afterAll(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items RESTART IDENTITY CASCADE`);
    await release();
  });

  it("writes the campaign once for two saves in a row", async () => {
    const start = await campaignVersion();

    await save("first");
    const afterFirst = await campaignVersion();
    expect(afterFirst.xmin).not.toBe(start.xmin);
    expect(afterFirst.updatedAt.getTime()).toBeGreaterThan(start.updatedAt.getTime());

    await save("second");
    const afterSecond = await campaignVersion();
    expect(afterSecond).toEqual(afterFirst);
  });

  it("still bumps the campaign when a session is deleted", async () => {
    const start = await campaignVersion();
    await save("first");
    const afterSave = await campaignVersion();
    expect(await sessions.softDeleteSession(sessionId, dm)).toBe(true);
    const afterDelete = await campaignVersion();
    expect(afterDelete.xmin).not.toBe(afterSave.xmin);
    expect(afterDelete.updatedAt.getTime()).toBeGreaterThanOrEqual(start.updatedAt.getTime());
  });
});
