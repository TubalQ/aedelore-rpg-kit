import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Deleting the account answers where the browser goes next: /account-deleted,
// with the step for the sign-in when the instance has it on and the account
// signed in through Keycloak.

const who = vi.hoisted(() => ({ user: null as { id: string; isAdmin: boolean } | null }));
vi.mock("@/lib/auth/api-auth", () => ({
  sessionAuth: async () => (who.user ? { user: who.user } : null),
  apiAuth: async () => (who.user ? { user: who.user } : null),
}));

const url = process.env.TEST_DATABASE_URL;
const ISSUER = "https://auth.example.org/auth/realms/test";

describe.skipIf(!url)("POST /api/account/delete (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { eq, sql } = await import("drizzle-orm");
  const { users, accounts } = await import("@/lib/db/schema");
  const { setSettings } = await import("@/lib/db/queries/app-settings");
  const route = await import("./route");

  let release: () => Promise<void> = async () => {};
  const truncate = () => db.execute(sql`TRUNCATE users, app_settings RESTART IDENTITY CASCADE`);

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
  }, 600_000);
  beforeEach(async () => {
    await truncate();
    vi.stubEnv("AUTH_KEYCLOAK_ISSUER", ISSUER);
    vi.stubEnv("AUTH_KEYCLOAK_ID", "app");
    vi.stubEnv("AUTH_URL", "https://example.org");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    who.user = null;
  });
  afterAll(async () => {
    await truncate();
    await release();
  });

  const account = async (provider: string | null): Promise<string> => {
    const [{ id }] = await db.insert(users).values({ name: "Mira", email: `m${Math.random()}@example.invalid` }).returning({ id: users.id });
    if (provider) await db.insert(accounts).values({ userId: id, type: "oidc", provider, providerAccountId: `sub-${id}` });
    who.user = { id, isAdmin: false };
    return id;
  };
  const del = async (): Promise<{ status: number; body: { ok?: boolean; next?: string; code?: string } }> => {
    const res = await route.POST(new NextRequest("http://localhost/api/account/delete", { method: "POST" }), undefined);
    return { status: res.status, body: await res.json() };
  };

  it("sends a Keycloak account to the page with the second step when the instance has it on", async () => {
    await setSettings({ keycloakDeleteAccount: true });
    const id = await account("keycloak");
    const { status, body } = await del();
    expect(status).toBe(200);
    expect(body.next).toBe("/account-deleted?step=sign-in");
    const [u] = await db.select().from(users).where(eq(users.id, id));
    expect(u.deletedAt).not.toBeNull();
  });

  it("sends the browser straight to /account-deleted when the step is off or lacks configuration, or the account had no Keycloak sign-in", async () => {
    await account("keycloak");
    expect((await del()).body).toEqual({ ok: true, next: "/account-deleted" });
    await setSettings({ keycloakDeleteAccount: true });
    await account("credentials");
    expect((await del()).body).toEqual({ ok: true, next: "/account-deleted" });
    vi.stubEnv("AUTH_KEYCLOAK_ISSUER", "");
    await account("keycloak");
    expect((await del()).body).toEqual({ ok: true, next: "/account-deleted" });
  });

  it("deletes nothing without a session", async () => {
    const { status, body } = await del();
    expect([status, body.code]).toEqual([401, "unauthorized"]);
  });
});
