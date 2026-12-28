import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { SQL } from "drizzle-orm";
import postgres from "postgres";

// The direct health check against a real Postgres: its notification comes back
// on the LISTEN connection, a campaign's stream gets nothing from it, and the
// check is healthy again once postgres.js has listened anew after this file's
// own LISTEN connection was cut. It writes no rows, but takes its turn on the
// test database all the same: its notifications go out on the channel that
// change-notify.db.test.ts listens on, and the cut must hit this file's LISTEN
// connection and no other file's. That one is the listening backend that was
// not there before this file listened. The other listener the cut must leave
// alone is one this file opens itself: another file's LISTEN connection can
// end by itself at any time (its worker exits after it has released the test
// database), so it proves nothing either way.

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("the health check's live updates (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const root = mkdtempSync(join(tmpdir(), "health-db-"));
  mkdirSync(join(root, "public", "uploads"), { recursive: true });
  vi.spyOn(process, "cwd").mockReturnValue(root);
  const { db } = await import("@/lib/db/client");
  const { sql } = await import("drizzle-orm");
  const { CHANGES_CHANNEL, liveUpdatesAnswer, subscribeCampaign } = await import("@/lib/realtime/changes");
  const { GET } = await import("./route");

  const direct = (): NextRequest => new NextRequest("http://127.0.0.1:3002/api/health");
  const notify = (channel: string, payload: string): Promise<unknown> => db.execute(sql`SELECT pg_notify(${channel}, ${payload})`);
  const backends = async (where: SQL): Promise<number[]> =>
    (Array.from(await db.execute(sql`SELECT pid FROM pg_stat_activity WHERE datname = current_database() AND ${where}`)) as { pid: number }[])
      .map((r) => r.pid);
  const listening = (): Promise<number[]> => backends(sql`query ILIKE 'listen %'`);

  let release: () => Promise<void> = async () => {};
  /** The backends that were listening before this file did. */
  let others: number[] = [];
  /** Another process's LISTEN connection, as a second app instance would hold. */
  const bystander = postgres(url, { max: 1, onnotice: () => {} });
  let bystanderPid = 0;
  /** This file's LISTEN backends: the listening ones that came after `others`. */
  const own = async (): Promise<number[]> => (await listening()).filter((pid) => !others.includes(pid));

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
    [{ pid: bystanderPid }] = await bystander<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
    // The last statement on its connection, so pg_stat_activity shows it as listening.
    await bystander.unsafe(`LISTEN ${CHANGES_CHANNEL}`);
    others = await listening();
  }, 600_000);

  afterAll(async () => {
    await bystander.end({ timeout: 5 });
    await release();
    rmSync(root, { recursive: true, force: true });
  });

  it("is healthy when the notification comes back, and opens the LISTEN connection for it", async () => {
    expect(await own()).toEqual([]);
    const res = await GET(direct());
    expect({ status: res.status, body: await res.json() }).toEqual({
      status: 200,
      body: { ok: true, checks: { database: true, liveUpdates: true, uploads: true } },
    });
    expect(await own()).toHaveLength(1);
  });

  it("is not answered by a notification on another channel", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const elsewhere = (_channel: string, payload: string): Promise<unknown> => notify("some_other_channel", payload);
    expect(await liveUpdatesAnswer(elsewhere, 300)).toBe(false);
  });

  it("reaches no campaign's stream, while the changes still do", async () => {
    const heard: { t: string }[] = [];
    const unsubscribe = await subscribeCampaign(4242, {
      userId: "00000000-0000-4000-8000-000000004242",
      change: (event) => heard.push(event),
      gone: () => {},
      failed: () => {},
    });
    try {
      expect(await liveUpdatesAnswer(notify, 3000)).toBe(true);
      expect(heard).toEqual([]);
      await notify(CHANGES_CHANNEL, JSON.stringify({ t: "characters", c: 4242 }));
      await vi.waitFor(() => expect(heard.map((e) => e.t)).toEqual(["characters"]));
    } finally {
      unsubscribe();
    }
  });

  it("is healthy again after its own LISTEN connection was cut, and leaves the other listeners alone", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const cut = await own();
    expect(cut).toHaveLength(1);
    const [terminated] = Array.from(await db.execute(sql`SELECT pg_terminate_backend(${cut[0]}) AS done`)) as { done: boolean }[];
    expect(terminated).toEqual({ done: true });
    // Gone first, so that no probe below can be answered by the old backend.
    await vi.waitFor(async () => expect(await backends(sql`pid = ${cut[0]}`)).toEqual([]), { timeout: 5_000, interval: 50 });
    await vi.waitFor(async () => expect(await liveUpdatesAnswer(notify, 500)).toBe(true), { timeout: 15_000, interval: 200 });
    const anew = await own();
    expect(anew).toHaveLength(1);
    expect(anew).not.toEqual(cut);
    expect(await listening()).toContain(bystanderPid);
  }, 25_000);
});
