// Schema migrations.
//
// drizzle/ is the only source of the schema. The image carries its own
// migrations, so the code and the schema it needs always travel together. Run
// it in the app's image before the new code starts:
//
//   node scripts/migrate.mjs            run the pending migrations
//   node scripts/migrate.mjs --status   print the state as JSON, change nothing
//   node scripts/migrate.mjs --baseline <tag>
//                                       one-off step for a database that already
//                                       has the schema up to and including <tag>
//                                       but no migrations table: marks those
//                                       migrations as run
//
// Reads DATABASE_URL. Takes an advisory lock, so that two runs never migrate at
// the same time. All pending migrations run in one transaction (Drizzle's
// migrator): all of them or none.
//
// The connection has limits (see LOCK_TIMEOUT_MS below): a migration that waits
// for a lock queues every later query on the table behind it, so the players'
// saves hang while it waits. Better that the run stops after a few seconds,
// with nothing changed, and the deploy stops before the new code starts.
//
// Every migration that has run is compared with its file. A file changed after
// it ran stops everything: a migration that ran never changes, a change is a
// new migration.

import { readMigrationFiles } from "drizzle-orm/migrator";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");
// Arbitrary but fixed: the same key in every run.
const LOCK_KEY = 7_291_126;
const TABLE = 'drizzle."__drizzle_migrations"';

function fail(message) {
  console.error(`!! ${message}`);
  process.exit(1);
}

const url = process.env.DATABASE_URL;
if (!url) fail("DATABASE_URL is not set");

const args = process.argv.slice(2);
const mode = args[0] === "--status" ? "status" : args[0] === "--baseline" ? "baseline" : args.length ? null : "migrate";
if (!mode) fail(`unknown argument: ${args.join(" ")}`);

const journal = JSON.parse(readFileSync(join(MIGRATIONS, "meta", "_journal.json"), "utf8"));
const files = readMigrationFiles({ migrationsFolder: MIGRATIONS }).map((m, i) => ({
  tag: journal.entries[i].tag,
  when: m.folderMillis,
  hash: m.hash,
}));

// A data migration says what it did with RAISE NOTICE 'data: ...', so that a
// row it left alone shows in the deploy log. Postgres' own notices
// ("does not exist, skipping") stay quiet.
// lock_timeout: the longest wait for a lock, on a table another session holds
// or on another run's advisory lock. statement_timeout: the longest time for
// one statement; a statement that slow is an error, and it holds its locks all
// the while. idle_in_transaction: a run that stops in the middle of its
// transaction lets go of its locks. A parameter in DATABASE_URL
// (?statement_timeout=...) wins, for a large database that needs more time.
const LOCK_TIMEOUT_MS = 10_000;
const STATEMENT_TIMEOUT_MS = 120_000;
const IDLE_IN_TRANSACTION_TIMEOUT_MS = 60_000;

const sql = postgres(url, {
  max: 1,
  connection: {
    lock_timeout: LOCK_TIMEOUT_MS,
    statement_timeout: STATEMENT_TIMEOUT_MS,
    idle_in_transaction_session_timeout: IDLE_IN_TRANSACTION_TIMEOUT_MS,
  },
  onnotice: (notice) => {
    if (typeof notice.message === "string" && notice.message.startsWith("data: ")) console.log(`>> ${notice.message}`);
  },
});

async function applied() {
  const [{ exists }] = await sql`select to_regclass(${TABLE}) is not null as exists`;
  if (!exists) return null;
  return sql`select hash, created_at::text as created_at from drizzle."__drizzle_migrations" order by created_at`;
}

// The migrations' statements go through drizzle, which puts the driver's error
// in a DrizzleQueryError with the PostgresError as its cause and the statement
// in its message. The lock and the checks here go straight to postgres.js. So
// the code is looked up through cause, like postgresCode in
// src/lib/api/route-helpers.ts.
function postgresError(err) {
  for (let e = err, depth = 0; e && typeof e === "object" && depth < 3; depth++) {
    if (typeof e.code === "string" && /^[0-9A-Z]{5}$/.test(e.code)) return e;
    e = e.cause;
  }
  return undefined;
}

function compare(rows) {
  const byWhen = new Map(files.map((f) => [String(f.when), f]));
  const problems = [];
  for (const row of rows) {
    const file = byWhen.get(row.created_at);
    if (!file) problems.push(`a migration that ran (created_at ${row.created_at}) is not in drizzle/`);
    else if (file.hash !== row.hash) problems.push(`${file.tag} has changed since it ran`);
  }
  const last = rows.length ? Number(rows[rows.length - 1].created_at) : -1;
  const pending = files.filter((f) => f.when > last).map((f) => f.tag);
  return { problems, pending };
}

try {
  await sql`select pg_advisory_lock(${LOCK_KEY})`;
  const rows = await applied();

  if (mode === "status") {
    const { problems, pending } = compare(rows ?? []);
    const appliedTags = (rows ?? []).map((r) => files.find((f) => String(f.when) === r.created_at)?.tag ?? `unknown:${r.created_at}`);
    console.log(JSON.stringify({ table: rows !== null, applied: appliedTags, pending, problems }));
  } else if (mode === "baseline") {
    const tag = args[1];
    const upTo = files.findIndex((f) => f.tag === tag);
    if (upTo < 0) fail(`no migration with the tag ${tag ?? "(none given)"}`);
    if (rows !== null && rows.length > 0) fail("the migrations table already has rows; no baseline is needed");
    const [{ has_schema }] = await sql`select to_regclass('public.users') is not null as has_schema`;
    if (!has_schema) fail("the database has no schema; run an ordinary migration instead");
    await sql.begin(async (tx) => {
      await tx`create schema if not exists drizzle`;
      await tx`create table if not exists drizzle."__drizzle_migrations" (id serial primary key, hash text not null, created_at bigint)`;
      for (const f of files.slice(0, upTo + 1)) {
        await tx`insert into drizzle."__drizzle_migrations" (hash, created_at) values (${f.hash}, ${f.when})`;
      }
    });
    console.log(`>> baseline: ${files.slice(0, upTo + 1).map((f) => f.tag).join(", ")} marked as run`);
  } else {
    const { problems, pending } = compare(rows ?? []);
    if (problems.length) fail(`the migrations do not match the database:\n   ${problems.join("\n   ")}`);
    if (rows === null && (await sql`select to_regclass('public.users') is not null as x`)[0].x) {
      fail("the database has the schema but no migrations table; run --baseline <last tag that ran> first");
    }
    if (!pending.length) {
      console.log(">> the schema is up to date, no migrations to run");
    } else {
      await migrate(drizzle(sql), { migrationsFolder: MIGRATIONS });
      console.log(`>> migrations run: ${pending.join(", ")}`);
    }
  }
} catch (err) {
  const pg = postgresError(err);
  const outer = err instanceof Error ? err.message : String(err);
  // Postgres' reason on the first line. When the error came from a migration,
  // drizzle's message, with the statement that failed, follows on the next lines.
  const reason = pg ? pg.message : outer;
  const statement = pg && pg !== err ? `\n   ${outer}` : "";
  if (pg?.code === "55P03") {
    fail(`waited longer than lock_timeout (${LOCK_TIMEOUT_MS / 1000} s unless DATABASE_URL says otherwise) for a lock another session or run holds; nothing has changed, run again when the lock is released (${reason})${statement}`);
  }
  if (pg?.code === "57014") {
    fail(`a statement took longer than statement_timeout (${STATEMENT_TIMEOUT_MS / 1000} s unless DATABASE_URL says otherwise) and was cancelled; nothing has changed (${reason})${statement}`);
  }
  fail(`${reason}${statement}`);
} finally {
  await sql.end({ timeout: 5 });
}
