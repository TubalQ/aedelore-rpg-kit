import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// The route reads and saves the signed-in account's own palette and
// language, and nothing else. An MCP token is not a browser session.

const who = vi.hoisted(() => ({ session: null as { user: { id: string; isAdmin: boolean } } | null, bearer: null as { user: { id: string; isAdmin: false } } | null }));
vi.mock("@/lib/auth/api-auth", () => ({
  sessionAuth: async () => who.session,
  apiAuth: async () => who.session ?? who.bearer,
}));

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("PATCH/GET /api/account/preferences (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql } = await import("drizzle-orm");
  const { users } = await import("@/lib/db/schema");
  const { getUserPreferences } = await import("@/lib/db/queries/users");
  const { resolvePalettes } = await import("@/lib/domain/themes");
  const { loadActiveSystem } = await import("@/systems/load");
  const { GET, PATCH } = await import("./route");
  let release: () => Promise<void> = async () => {};
  let me: string;
  let other: string;
  let palette: string;

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
    palette = Object.keys(resolvePalettes((await loadActiveSystem()).palettes))[1];
  }, 600_000);
  beforeEach(async () => {
    await db.execute(sql`TRUNCATE users RESTART IDENTITY CASCADE`);
    [{ id: me }, { id: other }] = await db
      .insert(users)
      .values([{ name: "Me" }, { name: "Other" }])
      .returning({ id: users.id });
    who.session = { user: { id: me, isAdmin: false } };
    who.bearer = null;
  });
  afterAll(async () => {
    await db.execute(sql`TRUNCATE users RESTART IDENTITY CASCADE`);
    await release();
  });

  const req = (method: string, body?: unknown) =>
    new NextRequest("http://test/api/account/preferences", {
      method,
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  it("saves on the signed-in account and reads it back", async () => {
    const res = await PATCH(req("PATCH", { theme: palette, locale: "sv" }), undefined);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ theme: palette, locale: "sv" });
    const got = await GET(req("GET"), undefined);
    expect(await got.json()).toEqual({ theme: palette, locale: "sv" });
    expect(await getUserPreferences(other)).toEqual({});
  });

  it("refuses a palette the game system does not have, with a code", async () => {
    const res = await PATCH(req("PATCH", { theme: "no-such-palette" }), undefined);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "unknownPalette" });
    expect(await getUserPreferences(me)).toEqual({});
  });

  it("saves the palette per light/dark mode, and refuses one the game system does not have", async () => {
    const res = await PATCH(req("PATCH", { themeLight: palette, themeDark: palette }), undefined);
    expect(await res.json()).toEqual({ themeLight: palette, themeDark: palette });
    for (const body of [{ themeLight: "no-such-palette" }, { theme: palette, themeDark: "no-such-palette" }]) {
      const refused = await PATCH(req("PATCH", body), undefined);
      expect(refused.status).toBe(400);
      expect(await refused.json()).toMatchObject({ code: "unknownPalette" });
    }
    expect(await getUserPreferences(me)).toEqual({ themeLight: palette, themeDark: palette });
  });

  it("refuses unknown keys, an unknown language and an empty save", async () => {
    for (const body of [{ theme: palette, userId: other }, { locale: "fr" }, {}]) {
      expect((await PATCH(req("PATCH", body), undefined)).status).toBe(400);
    }
    expect(await getUserPreferences(me)).toEqual({});
    expect(await getUserPreferences(other)).toEqual({});
  });

  it("needs a browser session: no session and an MCP token both get 401", async () => {
    who.session = null;
    expect((await GET(req("GET"), undefined)).status).toBe(401);
    who.bearer = { user: { id: me, isAdmin: false } };
    expect((await PATCH(req("PATCH", { locale: "sv" }), undefined)).status).toBe(401);
    expect(await getUserPreferences(me)).toEqual({});
  });
});
