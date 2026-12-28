import { describe, expect, it } from "vitest";

// The app's pool sends its limits when a connection opens (client.ts), so they
// hold without a setting in the shared Postgres. They must reach the server in
// the unit it reads them in (milliseconds), also inside a transaction, and the
// pool opens no more connections than its maximum, which the database role's
// connection limit is set above. Only reads, so it needs no turn on the test
// database.

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("database client limits (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db, DB_IDLE_IN_TRANSACTION_TIMEOUT_MS, DB_POOL_MAX, DB_STATEMENT_TIMEOUT_MS } = await import("@/lib/db/client");
  const { sql } = await import("drizzle-orm");

  type Row = { name: string; setting: string; unit: string };
  const query = sql`SELECT name, setting, unit FROM pg_settings WHERE name IN ('statement_timeout', 'idle_in_transaction_session_timeout')`;
  const byName = (rows: Iterable<unknown>): Record<string, Row> =>
    Object.fromEntries((Array.from(rows) as Row[]).map((r) => [r.name, r]));

  it("opens its connections with the statement and idle-in-transaction limits, in ms", async () => {
    const s = byName(await db.execute(query));
    expect(s.statement_timeout).toEqual({ name: "statement_timeout", setting: String(DB_STATEMENT_TIMEOUT_MS), unit: "ms" });
    expect(s.idle_in_transaction_session_timeout).toEqual({
      name: "idle_in_transaction_session_timeout",
      setting: String(DB_IDLE_IN_TRANSACTION_TIMEOUT_MS),
      unit: "ms",
    });
  });

  it("keeps the limits inside a transaction", async () => {
    const s = byName(await db.transaction((tx) => tx.execute(query)));
    expect(s.statement_timeout.setting).toBe(String(DB_STATEMENT_TIMEOUT_MS));
    expect(s.idle_in_transaction_session_timeout.setting).toBe(String(DB_IDLE_IN_TRANSACTION_TIMEOUT_MS));
  });

  it("opens at most DB_POOL_MAX connections, however many queries wait", async () => {
    expect(DB_POOL_MAX).toBe(10); // the role's connection limit is planned for it
    const pids = await Promise.all(
      Array.from({ length: DB_POOL_MAX + 5 }, async () => {
        const [row] = Array.from(await db.execute(sql`SELECT pg_backend_pid() AS pid, pg_sleep(0.2)`)) as { pid: number }[];
        return row.pid;
      }),
    );
    expect(new Set(pids).size).toBe(DB_POOL_MAX);
  });
});
