import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// The palette and the language follow the account,
// stored in users.preferences and saved by an atomic merge.

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("account preferences (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql, eq } = await import("drizzle-orm");
  const { users } = await import("@/lib/db/schema");
  const { anonymizeUser, getUserPreferences, updateUserPreferences } = await import("./users");
  let release: () => Promise<void> = async () => {};
  let me: string;
  let other: string;

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
  }, 600_000);
  beforeEach(async () => {
    await db.execute(sql`TRUNCATE users RESTART IDENTITY CASCADE`);
    [{ id: me }, { id: other }] = await db
      .insert(users)
      .values([{ name: "Me" }, { name: "Other" }])
      .returning({ id: users.id });
  });
  afterAll(async () => {
    await db.execute(sql`TRUNCATE users RESTART IDENTITY CASCADE`);
    await release();
  });

  it("a new account has no preferences", async () => {
    expect(await getUserPreferences(me)).toEqual({});
  });

  it("saves the palette and the language and reads them back", async () => {
    expect(await updateUserPreferences(me, { theme: "ember" })).toEqual({ theme: "ember" });
    expect(await updateUserPreferences(me, { locale: "sv" })).toEqual({ theme: "ember", locale: "sv" });
    expect(await getUserPreferences(me)).toEqual({ theme: "ember", locale: "sv" });
  });

  it("touches only the account it is given", async () => {
    await updateUserPreferences(me, { theme: "ember", locale: "sv" });
    expect(await getUserPreferences(other)).toEqual({});
  });

  it("two saves at once with different keys both land", async () => {
    await Promise.all([updateUserPreferences(me, { theme: "forest" }), updateUserPreferences(me, { locale: "sv" })]);
    expect(await getUserPreferences(me)).toEqual({ theme: "forest", locale: "sv" });
  });

  it("the palette per light/dark mode merges like the rest", async () => {
    await updateUserPreferences(me, { theme: "ember", themeDark: "ember" });
    await Promise.all([updateUserPreferences(me, { themeLight: "daylight" }), updateUserPreferences(me, { locale: "sv" })]);
    expect(await getUserPreferences(me)).toEqual({ theme: "ember", themeDark: "ember", themeLight: "daylight", locale: "sv" });
  });

  it("reads a damaged stored value as unset, and a save repairs it", async () => {
    await db.update(users).set({ preferences: { theme: 7, locale: "fr", extra: true } }).where(eq(users.id, me));
    expect(await getUserPreferences(me)).toEqual({});
    await db.execute(sql`UPDATE users SET preferences = '[1, 2]'::jsonb WHERE id = ${me}`);
    expect(await getUserPreferences(me)).toEqual({});
    expect(await updateUserPreferences(me, { locale: "en" })).toEqual({ locale: "en" });
    const [row] = await db.select({ preferences: users.preferences }).from(users).where(eq(users.id, me));
    expect(row.preferences).toEqual({ locale: "en" });
  });

  it("a deleted account has none and takes no save", async () => {
    await updateUserPreferences(me, { theme: "ember" });
    await anonymizeUser(me);
    expect(await getUserPreferences(me)).toBeNull();
    expect(await updateUserPreferences(me, { theme: "forest" })).toBeNull();
    const [row] = await db.select({ preferences: users.preferences }).from(users).where(eq(users.id, me));
    expect(row.preferences).toEqual({});
  });
});
