import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// The login history says which browser, system and
// kind of device signed in, and keeps a sign-in for 30 days.

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("login history (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql, eq } = await import("drizzle-orm");
  const { users, loginHistory } = await import("@/lib/db/schema");
  const { logLogin } = await import("./users");
  let release: () => Promise<void> = async () => {};
  let me: string;

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
  }, 600_000);
  beforeEach(async () => {
    await db.execute(sql`TRUNCATE users, login_history RESTART IDENTITY CASCADE`);
    [{ id: me }] = await db.insert(users).values({ name: "Me" }).returning({ id: users.id });
  });
  afterAll(async () => {
    await db.execute(sql`TRUNCATE users, login_history RESTART IDENTITY CASCADE`);
    await release();
  });

  it("stores the browser, system, device and client of a sign-in", async () => {
    const ua = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
    await logLogin(me, "192.0.2.7", ua, true, "keycloak");
    const [row] = await db.select().from(loginHistory).where(eq(loginHistory.userId, me));
    expect(row).toMatchObject({ ipAddress: "192.0.2.7", userAgent: ua, browser: "Safari", os: "iOS", device: "mobile", client: "web", method: "keycloak" });
  });

  it("removes sign-ins older than 30 days and keeps the rest", async () => {
    await db.insert(loginHistory).values([
      { userId: me, method: "keycloak", createdAt: sql`now() - interval '31 days'` },
      { userId: me, method: "keycloak", createdAt: sql`now() - interval '29 days'` },
    ]);
    await logLogin(me, null, null, true, "keycloak");
    const rows = await db.select({ createdAt: loginHistory.createdAt }).from(loginHistory).where(eq(loginHistory.userId, me));
    expect(rows).toHaveLength(2);
    const oldest = Math.min(...rows.map((r) => r.createdAt.getTime()));
    expect(Date.now() - oldest).toBeLessThan(30 * 24 * 3600 * 1000);
  });
});
