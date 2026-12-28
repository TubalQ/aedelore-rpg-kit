import postgres from "postgres";
import type { Tx } from "@/lib/db/queries/character-actions";

// Test files against the throwaway database (*.db.test.ts) empty its tables,
// and vitest runs files in parallel. Each such file holds this lock for its
// whole run, so they take turns. The lock lives on a connection of its own:
// a session-level advisory lock must be released on the connection that took it.
// A file waits for its turn in its beforeAll, with a timeout of 600 s: the
// files ahead in the queue run meanwhile, and with 120 s the slower CI timed
// out once the files grew, and a file that never got the lock then
// emptied the tables under another one in its afterAll.

const LOCK_KEY = 4_250_101;

/** Waits for the test database, and returns the function that releases it. */
export async function lockTestDatabase(url: string): Promise<() => Promise<void>> {
  const conn = postgres(url, { max: 1 });
  await conn`SELECT pg_advisory_lock(${LOCK_KEY})`;
  return async () => {
    await conn`SELECT pg_advisory_unlock(${LOCK_KEY})`;
    await conn.end();
  };
}

/**
 * Waits until `count` connections wait for a row lock (a SELECT ... FOR UPDATE
 * or an UPDATE on a row a test transaction holds). Lets a test hold a row,
 * start a request, and change the row while the request is between its read
 * and its write. Advisory lock waits (other test files) are not counted.
 */
export async function waitForRowLockWaiters(url: string, count = 1, timeoutMs = 10_000): Promise<void> {
  const conn = postgres(url, { max: 1 });
  try {
    const until = Date.now() + timeoutMs;
    for (;;) {
      const [row] = await conn<{ n: number }[]>`
        SELECT count(*)::int AS n FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock' AND wait_event IN ('transactionid', 'tuple')
      `;
      if (row && row.n >= count) return;
      if (Date.now() > until) throw new Error(`no ${count} row lock waiter(s) after ${timeoutMs} ms`);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  } finally {
    await conn.end();
  }
}

/**
 * Runs `work` in a transaction that stays open until `commit` is called, so
 * what `work` locked stays locked meanwhile. `tx` is that transaction, for
 * writes the test makes while another request waits for its locks. The test
 * file must have set DATABASE_URL before the first call.
 */
export async function holdInTransaction(work: (tx: Tx) => Promise<void>): Promise<{ tx: Tx; commit: () => Promise<void> }> {
  const { db } = await import("@/lib/db/client");
  let commit: () => void = () => {};
  let ready: (tx: Tx) => void = () => {};
  const isReady = new Promise<Tx>((r) => (ready = r));
  const done = db.transaction(async (tx) => {
    await work(tx);
    ready(tx);
    await new Promise<void>((r) => (commit = r));
  });
  // A failing `work` ends the transaction before it is ready: fail with it.
  const tx = await Promise.race([isReady, done.then(() => isReady)]);
  return {
    tx,
    commit: async () => {
      commit();
      await done;
    },
  };
}
