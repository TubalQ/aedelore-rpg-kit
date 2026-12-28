import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

// postgres-js connects lazily (only on the first query), so importing `db` never
// opens a connection. The only thing that must not blow up at build time is the
// missing DATABASE_URL: during `next build` (NEXT_PHASE set) we fall back to a
// placeholder connection string so the module - and the Auth.js Drizzle adapter,
// which type-checks a real drizzle instance - can load. The DB-backed pages render
// dynamically at request time, so nothing actually queries the placeholder.
// At runtime, DATABASE_URL is required.
const isBuild = process.env.NEXT_PHASE === "phase-production-build";
const connectionString =
  process.env.DATABASE_URL ??
  (isBuild ? "postgres://placeholder:placeholder@127.0.0.1:5432/placeholder" : undefined);

if (!connectionString) {
  throw new Error("DATABASE_URL environment variable is required");
}

// Limits per connection, sent when it opens, so that they travel with the app
// and need no setting in the shared Postgres. A statement that runs (or waits
// for a lock) longer than this is cancelled and its request fails, instead of
// holding a pool connection and its row locks with no end. A transaction left
// idle this long is ended by the server, which releases its locks. No request
// does other I/O inside a transaction, so this only catches a stuck one. A
// parameter in DATABASE_URL (?statement_timeout=...) takes precedence. The
// LISTEN connection for live updates (src/lib/realtime/changes.ts) is its own
// client and gets none of these: it sits idle by design.
export const DB_STATEMENT_TIMEOUT_MS = 30_000;
export const DB_IDLE_IN_TRANSACTION_TIMEOUT_MS = 60_000;

// At most this many connections in the pool (postgres.js's default, written
// out as a number to plan with); a query beyond them waits for a free one. The
// LISTEN connection is one more per process. The operator sets the database
// role's CONNECTION LIMIT above the two together, with room for a migration
// during a deploy: the limit keeps the app from taking every connection of a
// shared Postgres, and the app's own pool always fits under it.
export const DB_POOL_MAX = 10;

const client = postgres(connectionString, {
  max: DB_POOL_MAX,
  connection: {
    statement_timeout: DB_STATEMENT_TIMEOUT_MS,
    idle_in_transaction_session_timeout: DB_IDLE_IN_TRANSACTION_TIMEOUT_MS,
  },
});
export const db = drizzle(client, { schema });
