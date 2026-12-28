import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/api-auth", () => ({ apiAuth: async () => null, sessionAuth: async () => null }));

// A field at most fieldKb, counts per account and
// per campaign from app_settings, and a 4 MB cap per row in the database.

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("data limits (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql } = await import("drizzle-orm");
  const { users, campaigns, campaignItems, characters, appSettings } = await import("@/lib/db/schema");
  const { assertFieldSizes, assertRestoreUnderCount, assertStashUnderCount, assertUnderCount } = await import("./limits");
  const { errorResponse } = await import("./route-helpers");
  const { CodedHttpError } = await import("./http-error");
  const { setSettings, DEFAULT_LIMITS } = await import("@/lib/db/queries/app-settings");
  let release: () => Promise<void> = async () => {};
  let me: string;

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
  }, 600_000);
  beforeEach(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, app_settings RESTART IDENTITY CASCADE`);
    [{ id: me }] = await db.insert(users).values({ name: "Me" }).returning({ id: users.id });
  });
  afterAll(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, app_settings RESTART IDENTITY CASCADE`);
    await release();
  });

  const coded = async (p: Promise<unknown>) => {
    try {
      await p;
      return null;
    } catch (err) {
      return err instanceof CodedHttpError ? { status: err.status, code: err.code, params: err.params } : String(err);
    }
  };

  it("refuses a field over the limit and lets one under it through", async () => {
    expect(await coded(assertFieldSizes({ background: "x".repeat(10_000) }))).toBeNull();
    expect(await coded(assertFieldSizes({ background: "x".repeat(300 * 1024) }))).toEqual({
      status: 413,
      code: "fieldTooLarge",
      params: { field: "background", max: DEFAULT_LIMITS.fieldKb },
    });
  });

  it("counts against the limit in app_settings, changed without a build", async () => {
    await setSettings({ limits: { ...DEFAULT_LIMITS, campaignsPerUser: 2 } });
    await db.insert(campaigns).values([{ userId: me, name: "A" }]);
    expect(await coded(assertUnderCount("campaigns", me))).toBeNull();
    await db.insert(campaigns).values([{ userId: me, name: "B" }]);
    expect(await coded(assertUnderCount("campaigns", me))).toEqual({ status: 409, code: "tooManyCampaigns", params: { max: 2 } });
    await db.delete(appSettings);
  });

  // A trashed row stays stored, so create, trash and create again grew
  // the database without end, and trash, create and restore passed the limit.
  it("counts the trash before a create, and only the live rows before a restore", async () => {
    await setSettings({ limits: { ...DEFAULT_LIMITS, campaignsPerUser: 2 } });
    await db.insert(campaigns).values([{ userId: me, name: "A" }, { userId: me, name: "B", deletedAt: new Date() }]);
    expect(await coded(assertUnderCount("campaigns", me))).toEqual({ status: 409, code: "tooManyCampaigns", params: { max: 2 } });
    // B can come back: one live, under the limit.
    expect(await coded(assertRestoreUnderCount("campaigns", me))).toBeNull();
    // An account over the limit from before (or a lowered limit) restores nothing more.
    await db.insert(campaigns).values({ userId: me, name: "C" });
    expect(await coded(assertRestoreUnderCount("campaigns", me))).toEqual({ status: 409, code: "restoreOverLimit", params: { max: 2 } });
    await db.delete(appSettings);
  });

  it("counts the stash's NPC entries apart from its items and equipment", async () => {
    await setSettings({ limits: { ...DEFAULT_LIMITS, stashPerCampaign: 2 } });
    const [{ id: c }] = await db.insert(campaigns).values({ userId: me, name: "K" }).returning({ id: campaigns.id });
    // The NPC entries every session save makes leave the room for items.
    await db.insert(campaignItems).values([{ campaignId: c, kind: "npc", data: { name: "A" } }, { campaignId: c, kind: "npc", data: { name: "B" } }]);
    expect(await coded(assertStashUnderCount(c, "quest"))).toBeNull();
    expect(await coded(assertStashUnderCount(c, "npc"))).toEqual({ status: 409, code: "tooManyStashEntries", params: { max: 2 } });
    // Items and equipment share one count.
    await db.insert(campaignItems).values([{ campaignId: c, kind: "quest", data: { name: "x" } }, { campaignId: c, kind: "equipment", data: { name: "y" } }]);
    expect(await coded(assertStashUnderCount(c, "quest"))).toEqual({ status: 409, code: "tooManyStashEntries", params: { max: 2 } });
    // Enemy templates count with items and equipment.
    expect(await coded(assertStashUnderCount(c, "enemy"))).toEqual({ status: 409, code: "tooManyStashEntries", params: { max: 2 } });
    await db.delete(campaignItems).where(sql`${campaignItems.kind} = 'equipment'`);
    await db.insert(campaignItems).values({ campaignId: c, kind: "enemy", data: { name: "Bandit" } });
    expect(await coded(assertStashUnderCount(c, "quest"))).toEqual({ status: 409, code: "tooManyStashEntries", params: { max: 2 } });
    await db.delete(appSettings);
  });

  it("the database refuses a row over 4 MB, answered as 413", async () => {
    let caught: unknown = null;
    try {
      await db.insert(characters).values({ userId: me, name: "Huge", data: { background: "x".repeat(4 * 1024 * 1024 + 10) } });
    } catch (err) {
      caught = err;
    }
    expect(caught).not.toBeNull();
    const res = errorResponse(caught, "test");
    expect(res.status).toBe(413);
    expect(await res.json()).toMatchObject({ code: "rowTooLarge" });
  });
});
