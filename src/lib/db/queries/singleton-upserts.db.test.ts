import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// The admin's saves of rows that exist once (app settings, UI text) or
// once per kind (system data) are one upsert each. They used to read, merge in
// the app and then update or insert, so a save at the same moment lost the
// other's keys, and two first saves collided on the key (409). Same setup as
// the other *.db.test.ts files: an empty throwaway database with the schema.

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("upserts of singleton rows (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql, eq, and } = await import("drizzle-orm");
  const { appSettings, uiText, systemData } = await import("@/lib/db/schema");
  const { setSettings, getSettings, DEFAULT_LIMITS } = await import("./app-settings");
  const { setUiText } = await import("./ui-text");
  const { setKind } = await import("./system-data");
  const { DEFAULT_SYSTEM } = await import("@/systems");
  const { waitForRowLockWaiters } = await import("@/lib/db/test-database-lock");
  let release: () => Promise<void> = async () => {};

  const settingsRow = async () => (await db.select({ data: appSettings.data }).from(appSettings).where(eq(appSettings.id, 1)))[0]?.data;
  const uiTextRow = async () => (await db.select({ data: uiText.data }).from(uiText).where(eq(uiText.id, 1)))[0]?.data;

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
    // Refuse to run against a database with game data or characters in it.
    const [{ n }] = Array.from(await db.execute(sql`SELECT (SELECT count(*) FROM characters) + (SELECT count(*) FROM system_data) AS n`)) as { n: string | number }[];
    if (Number(n) > 0) throw new Error("TEST_DATABASE_URL must point at an empty throwaway database");
  }, 600_000);
  beforeEach(async () => {
    await db.execute(sql`TRUNCATE app_settings, ui_text, system_data`);
  });
  afterAll(async () => {
    await db.execute(sql`TRUNCATE app_settings, ui_text, system_data`);
    await release();
  });

  /**
   * Runs the save while the test transaction holds the row (or its first
   * insert, not yet committed) and changes it, until the save waits for it.
   */
  const whileHeld = async (hold: (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => Promise<unknown>, save: () => Promise<void>): Promise<void> => {
    let pending: Promise<void> = Promise.resolve();
    await db.transaction(async (tx) => {
      await hold(tx);
      pending = save();
      await waitForRowLockWaiters(url);
    });
    await pending;
  };

  it("a settings save keeps a key another save wrote meanwhile", async () => {
    await setSettings({ analyticsId: "old" });
    await whileHeld(
      (tx) => tx.update(appSettings).set({ data: sql`${appSettings.data} || '{"otherKey": "kept"}'::jsonb` }).where(eq(appSettings.id, 1)),
      () => setSettings({ analyticsId: "new" }),
    );
    expect(await settingsRow()).toEqual({ analyticsId: "new", limits: DEFAULT_LIMITS, contactEmail: null, keycloakDeleteAccount: false, otherKey: "kept" });
  });

  it("two first settings saves at once do not collide on the row", async () => {
    await whileHeld(
      (tx) => tx.insert(appSettings).values({ id: 1, data: { otherKey: "first" } }),
      () => setSettings({ analyticsId: "second" }),
    );
    expect(await settingsRow()).toEqual({ analyticsId: "second", otherKey: "first" });
  });

  it("reading the settings gives only known keys, so the admin page can save them back", async () => {
    await db.insert(appSettings).values({ id: 1, data: { analyticsId: "x", registrationOpen: true, credentialsEnabled: true } });
    expect(await getSettings()).toEqual({ analyticsId: "x", limits: DEFAULT_LIMITS, contactEmail: null, keycloakDeleteAccount: false });
  });

  it("a first save of the settings writes the defaults with the patch", async () => {
    await setSettings({});
    expect(await settingsRow()).toEqual({ analyticsId: null, limits: DEFAULT_LIMITS, contactEmail: null, keycloakDeleteAccount: false });
  });

  it("two first UI text saves at once do not collide on the row, the later one wins", async () => {
    await whileHeld(
      (tx) => tx.insert(uiText).values({ id: 1, data: { sv: { a: "först" } } }),
      () => setUiText({ en: { b: "second" } }),
    );
    expect(await uiTextRow()).toEqual({ en: { b: "second" } });
    await setUiText({ sv: { c: "tredje" } });
    expect(await uiTextRow()).toEqual({ sv: { c: "tredje" } });
  });

  it("two first saves of a system data kind at once give one row and no error", async () => {
    const system = process.env.NEXT_PUBLIC_ACTIVE_SYSTEM ?? DEFAULT_SYSTEM;
    await whileHeld(
      (tx) => tx.insert(systemData).values({ system, kind: "testKind", data: { from: "first" } }),
      async () => {
        await setKind("testKind", { from: "second" }, null);
      },
    );
    const kindRows = () => db.select({ data: systemData.data }).from(systemData).where(and(eq(systemData.system, system), eq(systemData.kind, "testKind")));
    // The save that waited wrote its whole value over the first one.
    expect(await kindRows()).toEqual([{ data: { from: "second" } }]);
    await setKind("testKind", { from: "third" }, null);
    expect(await kindRows()).toEqual([{ data: { from: "third" } }]);
  });
});
