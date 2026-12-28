import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { DEFAULT_SYSTEM } from "@/systems";

// The history of the rules data in /system-admin. The list shows a
// kind's earlier versions, newest first, with who saved each and its size; a
// restore puts one back through the same path as a save (the kind's write
// schema, the guard on names still in use, the history row with the admin);
// and a save or restore that says which version the editor loaded is refused
// with systemDataChanged (409) when someone saved the kind since. A save
// without it, from a page older than the check, goes through as before. Same
// setup as the other *.db.test.ts files: an empty throwaway database with the
// schema.

// The caller: signed in in the browser, or (viaToken) known only from a bearer token.
const who = vi.hoisted(() => ({ user: null as { id: string; isAdmin: boolean } | null, viaToken: false }));
vi.mock("@/lib/auth/api-auth", () => ({
  sessionAuth: async () => (who.user && !who.viaToken ? { user: who.user } : null),
  apiAuth: async () => (who.user ? { user: who.user } : null),
}));

const url = process.env.TEST_DATABASE_URL;
const SYSTEM = process.env.NEXT_PUBLIC_ACTIVE_SYSTEM ?? DEFAULT_SYSTEM;
const KIND = "religions";

const religion = (name: string) => ({ name, deity: "", description: "", bonuses: [] });
const religions = (...names: string[]) => ({ names, data: Object.fromEntries(names.map((n) => [n, religion(n)])) });

describe.skipIf(!url)("the rules data's history, restore and stale saves (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql, and, desc, eq } = await import("drizzle-orm");
  const { users, characters, systemData, systemDataHistory } = await import("@/lib/db/schema");
  const { invalidateSystemDataCache, setKind } = await import("@/lib/db/queries/system-data");
  const { CodedHttpError } = await import("@/lib/api/http-error");
  const kindRoute = await import("./[kind]/route");
  const historyRoute = await import("./[kind]/history/route");
  const restoreRoute = await import("./[kind]/restore/route");
  let release: () => Promise<void> = async () => {};
  let mira: string;
  let ture: string;

  type Answer = { status: number; body: Record<string, unknown> };
  const call = async (
    as: string,
    handler: (req: NextRequest, ctx: { params: Promise<{ kind: string }> }) => Promise<Response>,
    method: string,
    path: string,
    body?: unknown,
  ): Promise<Answer> => {
    who.user = { id: as, isAdmin: true };
    try {
      const res = await handler(
        new NextRequest(`http://test/api/system-admin/${path}`, {
          method,
          ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
        }),
        { params: Promise.resolve({ kind: KIND }) },
      );
      return { status: res.status, body: (await res.json()) as Record<string, unknown> };
    } finally {
      who.user = null;
      who.viaToken = false;
    }
  };
  const load = (as: string) => call(as, kindRoute.GET, "GET", KIND);
  const put = (as: string, data: unknown, expected?: { expectedUpdatedAt: string | null }) => call(as, kindRoute.PUT, "PUT", KIND, { data, ...expected });
  const listHistory = (as: string) => call(as, historyRoute.GET, "GET", `${KIND}/history`);
  const restore = (as: string, body: unknown) => call(as, restoreRoute.POST, "POST", `${KIND}/restore`, body);

  const stored = async (): Promise<unknown> =>
    (await db.select({ data: systemData.data }).from(systemData).where(and(eq(systemData.system, SYSTEM), eq(systemData.kind, KIND))))[0]?.data;
  const newestHistory = async () =>
    (
      await db
        .select({ data: systemDataHistory.data, changedBy: systemDataHistory.changedBy })
        .from(systemDataHistory)
        .where(and(eq(systemDataHistory.system, SYSTEM), eq(systemDataHistory.kind, KIND)))
        .orderBy(desc(systemDataHistory.id))
        .limit(1)
    )[0];
  const versionsOf = async (as: string) =>
    (await listHistory(as)).body.versions as { id: number; savedAt: string; savedBy: string | null; bytes: number }[];

  /** Three saves: a seed without an admin, then Mira, then Ture. */
  async function threeVersions(): Promise<void> {
    await setKind(KIND, religions("None"), null);
    expect((await put(mira, religions("None", "Old Faith"))).status).toBe(200);
    expect((await put(ture, religions("None", "Old Faith", "New Way"))).status).toBe(200);
  }

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
    const [{ n }] = Array.from(await db.execute(sql`SELECT (SELECT count(*) FROM characters) + (SELECT count(*) FROM system_data) AS n`)) as { n: string | number }[];
    if (Number(n) > 0) throw new Error("TEST_DATABASE_URL must point at an empty throwaway database");
  }, 600_000);

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE users, characters, system_data, system_data_history RESTART IDENTITY CASCADE`);
    invalidateSystemDataCache();
    [{ id: mira }, { id: ture }] = await db
      .insert(users)
      .values([{ name: "Mira Ek", displayName: "Mira", isAdmin: true }, { name: "Ture Account", displayName: "Ture", isAdmin: true }])
      .returning({ id: users.id });
  });

  afterAll(async () => {
    await db.execute(sql`TRUNCATE users, characters, system_data, system_data_history RESTART IDENTITY CASCADE`);
    invalidateSystemDataCache();
    await release();
  });

  describe("the list", () => {
    it("has the earlier versions newest first, who saved each and the size, and who saved the live one", async () => {
      await threeVersions();
      const { status, body } = await listHistory(mira);
      expect(status).toBe(200);
      expect(body.current).toEqual({ savedAt: (await load(mira)).body.updatedAt, savedBy: "Ture" });
      const versions = body.versions as { savedBy: string | null; bytes: number }[];
      // Mira saved the second value; the first came from a seed, with no one behind it.
      expect(versions.map((v) => v.savedBy)).toEqual(["Mira", null]);
      // The second value has one religion more than the first.
      expect(versions[0].bytes).toBeGreaterThan(versions[1].bytes);
      expect(versions[1].bytes).toBeGreaterThanOrEqual(JSON.stringify(religions("None")).length);
      // Only the facts: the values stay on the server until a restore reads them.
      expect(JSON.stringify(body)).not.toContain("Old Faith");
    });

    it("names no one for a value an account that is gone saved", async () => {
      await threeVersions();
      await db.update(users).set({ name: null, displayName: null, deletedAt: new Date() }).where(eq(users.id, mira));
      expect((await versionsOf(ture)).map((v) => v.savedBy)).toEqual([null, null]);
    });

    it("names an admin by the display name only, never by the name from the sign-in", async () => {
      await threeVersions();
      await db.update(users).set({ displayName: null }).where(eq(users.id, mira));
      const { body } = await listHistory(ture);
      expect((body.versions as { savedBy: string | null }[]).map((v) => v.savedBy)).toEqual([null, null]);
      expect(JSON.stringify(body)).not.toContain("Mira Ek");
    });

    it("is empty for a kind that reads the seed", async () => {
      expect((await listHistory(mira)).body).toEqual({ current: null, versions: [] });
    });

    it("and the restore take only the browser session", async () => {
      await threeVersions();
      const [, first] = await versionsOf(mira);
      who.viaToken = true;
      expect((await listHistory(mira)).status).toBe(401);
      who.viaToken = true;
      expect((await restore(mira, { versionId: first.id })).status).toBe(401);
      expect(await stored()).toEqual(religions("None", "Old Faith", "New Way"));
    });
  });

  describe("a restore", () => {
    it("puts the version back like a save, and keeps the value it replaced with the admin who restored", async () => {
      await threeVersions();
      const [, first] = await versionsOf(mira);
      const loaded = (await load(mira)).body.updatedAt as string;
      const res = await restore(mira, { versionId: first.id, expectedUpdatedAt: loaded });
      expect(res).toMatchObject({ status: 200, body: { ok: true, warnings: [] } });
      expect(await stored()).toEqual(religions("None"));
      expect(await newestHistory()).toEqual({ data: religions("None", "Old Faith", "New Way"), changedBy: mira });
      // The answer is the version the editor has now, as the next load says.
      expect((await load(mira)).body.updatedAt).toBe(res.body.updatedAt);
      expect((await listHistory(mira)).body.current).toMatchObject({ savedBy: "Mira" });
    });

    it("is refused when it removes a name a character still uses, and writes nothing", async () => {
      await threeVersions();
      await db.insert(characters).values({ userId: mira, name: "Bram", data: { religion: "New Way" } });
      const [second] = await versionsOf(mira);
      const res = await restore(mira, { versionId: second.id });
      expect(res).toMatchObject({ status: 409, body: { code: "rulesNamesInUse", details: [{ name: "New Way", characters: 1 }] } });
      expect(await stored()).toEqual(religions("None", "Old Faith", "New Way"));
    });

    it("is refused for an old value the kind's write schema refuses now", async () => {
      await threeVersions();
      const [{ id }] = await db
        .insert(systemDataHistory)
        .values({ system: SYSTEM, kind: KIND, data: { names: "None" }, updatedAt: new Date() })
        .returning({ id: systemDataHistory.id });
      const res = await restore(mira, { versionId: id });
      expect(res).toMatchObject({ status: 400, body: { error: "Validation failed" } });
      expect(await stored()).toEqual(religions("None", "Old Faith", "New Way"));
    });

    it("finds only this kind's versions", async () => {
      await threeVersions();
      await setKind("races", { names: [] }, null);
      await setKind("races", { names: ["Dwarf"] }, mira);
      const [{ id: racesVersion }] = await db.select({ id: systemDataHistory.id }).from(systemDataHistory).where(eq(systemDataHistory.kind, "races"));
      expect((await restore(mira, { versionId: racesVersion })).status).toBe(404);
      expect((await restore(mira, { versionId: 999_999 })).status).toBe(404);
      expect((await restore(mira, { versionId: "1" })).status).toBe(400);
      expect(await stored()).toEqual(religions("None", "Old Faith", "New Way"));
    });

    it("is refused when the kind was saved after the editor loaded it", async () => {
      await threeVersions();
      const loaded = (await load(mira)).body.updatedAt as string;
      expect((await put(ture, religions("None", "Old Faith", "New Way", "Fourth"))).status).toBe(200);
      const [, , first] = await versionsOf(mira);
      expect(await restore(mira, { versionId: first.id, expectedUpdatedAt: loaded })).toMatchObject({ status: 409, body: { code: "systemDataChanged" } });
      expect(await stored()).toEqual(religions("None", "Old Faith", "New Way", "Fourth"));
    });
  });

  describe("a save that says which version it was loaded as", () => {
    it("goes through on that version, and is refused with systemDataChanged once someone saved since", async () => {
      await setKind(KIND, religions("None"), null);
      const loaded = (await load(mira)).body.updatedAt as string;
      const other = (await load(ture)).body.updatedAt as string;
      expect(loaded).toBe(other);

      const first = await put(ture, religions("None", "Old Faith"), { expectedUpdatedAt: other });
      expect(first.status).toBe(200);
      expect(first.body.updatedAt).not.toBe(loaded);

      const late = await put(mira, religions("None", "Lost"), { expectedUpdatedAt: loaded });
      expect(late).toEqual({ status: 409, body: { error: expect.any(String), code: "systemDataChanged" } });
      expect(await stored()).toEqual(religions("None", "Old Faith"));
      // Nothing was replaced by the refused save.
      expect(await newestHistory()).toEqual({ data: religions("None"), changedBy: ture });

      // On the version it got back, the next save goes through.
      expect((await put(ture, religions("None", "Old Faith", "New Way"), { expectedUpdatedAt: first.body.updatedAt as string })).status).toBe(200);
    });

    it("compares in milliseconds, as the editor got the row written by a migration", async () => {
      await db.execute(sql`INSERT INTO system_data (system, kind, data, updated_at) VALUES (${SYSTEM}, ${KIND}, ${JSON.stringify(religions("None"))}::jsonb, '2026-11-29 07:02:31.658179')`);
      invalidateSystemDataCache();
      const loaded = (await load(mira)).body.updatedAt as string;
      expect(loaded).toBe("2026-11-29T07:02:31.658Z");
      expect((await put(mira, religions("None", "Old Faith"), { expectedUpdatedAt: loaded })).status).toBe(200);
    });

    it("with null (the editor read the seed) makes the row, and is refused when someone made it first", async () => {
      expect((await load(mira)).body.updatedAt).toBeNull();
      expect((await put(mira, religions("None"), { expectedUpdatedAt: null })).status).toBe(200);
      expect(await put(ture, religions("Other"), { expectedUpdatedAt: null })).toMatchObject({ status: 409, body: { code: "systemDataChanged" } });
      // A version for a row that is not there is no seed either.
      await db.delete(systemData).where(eq(systemData.kind, KIND));
      expect(await put(ture, religions("Other"), { expectedUpdatedAt: "2026-11-29T07:02:31.658Z" })).toMatchObject({ status: 409 });
      expect(await stored()).toBeUndefined();
    });

    it("of two at once from the same version, lets one through", async () => {
      await setKind(KIND, religions("None"), null);
      const loaded = (await load(mira)).body.updatedAt as string;
      const both = await Promise.allSettled([
        setKind(KIND, religions("None", "A"), mira, loaded),
        setKind(KIND, religions("None", "B"), ture, loaded),
      ]);
      expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
      const refused = both.find((r) => r.status === "rejected");
      expect(refused?.status === "rejected" && refused.reason instanceof CodedHttpError && refused.reason.code).toBe("systemDataChanged");

      // And of two first saves of a kind, one.
      const first = await Promise.allSettled([setKind("races", { names: ["A"] }, mira, null), setKind("races", { names: ["B"] }, ture, null)]);
      expect(first.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    });

    it("without the version, from a page older than the check, replaces whatever is there", async () => {
      await setKind(KIND, religions("None"), null);
      const loaded = (await load(mira)).body.updatedAt as string;
      expect((await put(ture, religions("None", "Old Faith"))).status).toBe(200);
      expect((await put(mira, religions("None", "Late"))).status).toBe(200);
      expect(await stored()).toEqual(religions("None", "Late"));
      expect((await load(mira)).body.updatedAt).not.toBe(loaded);
    });
  });
});
