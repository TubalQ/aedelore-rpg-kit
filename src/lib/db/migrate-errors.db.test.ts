import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// scripts/migrate.mjs runs the migrations through drizzle, which wraps the
// driver's error in a DrizzleQueryError with the PostgresError as its cause. A
// migration that waits for a lock (players saving during a deploy) must still
// get the clear message that nothing changed, with Postgres' own reason.
//
// Each run gets its own scratch database with an empty migrations table, so
// every migration in drizzle/ is pending, whichever they are. A SHARE lock on
// that table lets the script's reads pass and makes drizzle's insert after the
// first migration wait. The test needs no turn on the test database.

const url = process.env.TEST_DATABASE_URL;
const SCRIPT = fileURLToPath(new URL("../../../scripts/migrate.mjs", import.meta.url));
const TABLE = 'drizzle."__drizzle_migrations"';

type Run = { status: number | null; stdout: string; stderr: string };

function migrate(databaseUrl: string): Promise<Run> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SCRIPT], { env: { ...process.env, DATABASE_URL: databaseUrl } });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
}

describe.skipIf(!url)("migrate.mjs when a migration waits for a lock (database)", () => {
  if (!url) return;
  const name = `migrate_errors_${process.pid}`;
  const scratch = new URL(url);
  scratch.pathname = `/${name}`;
  const admin = postgres(url, { max: 1, onnotice: () => {} });
  const holder = postgres(scratch.toString(), { max: 2, onnotice: () => {} });

  // CREATE and DROP DATABASE copy and remove a whole database's files and
  // wait for every backend to let go of it: on a test host busy with the other
  // files, together with ending the connections, that can take longer than
  // the default 10 s a hook gets, which failed the file after its tests passed.
  const DATABASE_HOOK_TIMEOUT_MS = 60_000;

  beforeAll(async () => {
    await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${name}`);
    await holder`CREATE SCHEMA drizzle`;
    await holder.unsafe(`CREATE TABLE ${TABLE} (id serial PRIMARY KEY, hash text NOT NULL, created_at bigint)`);
  }, DATABASE_HOOK_TIMEOUT_MS);

  afterAll(async () => {
    await holder.end({ timeout: 5 });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.end({ timeout: 5 });
  }, DATABASE_HOOK_TIMEOUT_MS);

  async function withTableLocked(run: () => Promise<Run>): Promise<Run> {
    const conn = await holder.reserve();
    try {
      await conn`BEGIN`;
      await conn.unsafe(`LOCK TABLE ${TABLE} IN SHARE MODE`);
      return await run();
    } finally {
      await conn`ROLLBACK`;
      conn.release();
    }
  }

  async function nothingChanged(): Promise<void> {
    const [{ tables }] = await holder<{ tables: number }[]>`SELECT count(*)::int AS tables FROM pg_tables WHERE schemaname = 'public'`;
    const [{ rows }] = await holder.unsafe<{ rows: number }[]>(`SELECT count(*)::int AS rows FROM ${TABLE}`);
    expect({ tables, rows }).toEqual({ tables: 0, rows: 0 });
  }

  it("stops after lock_timeout with the lock message and the reason, and changes nothing", async () => {
    const res = await withTableLocked(() => migrate(scratch.toString()));
    expect(res.status).toBe(1);
    expect(res.stderr).toContain("waited longer than lock_timeout");
    expect(res.stderr).toContain("nothing has changed, run again when the lock is released");
    expect(res.stderr).toContain("canceling statement due to lock timeout");
    await nothingChanged();
  }, 60_000);

  it("stops after a statement_timeout from DATABASE_URL with its message and the reason", async () => {
    const short = new URL(scratch);
    short.searchParams.set("statement_timeout", "3000");
    const res = await withTableLocked(() => migrate(short.toString()));
    expect(res.status).toBe(1);
    expect(res.stderr).toContain("took longer than statement_timeout");
    expect(res.stderr).toContain("canceling statement due to statement timeout");
    await nothingChanged();
  }, 60_000);
});
