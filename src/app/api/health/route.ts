import { access, constants } from "node:fs/promises";
import { NextRequest, NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { loggableError } from "@/lib/db/loggable-error";
import { isDirectCaller } from "@/lib/api/direct-caller";
import { uploadsDir } from "@/lib/api/uploads-dir";
import { liveUpdatesAnswer } from "@/lib/realtime/changes";

// Health check for the container's health check, and any deploy tool or
// monitor that calls it on the loopback. The front page answers 200 without
// touching the database, so it cannot tell whether saves work. This one asks
// the database, and gives up after 3 s.
//
// Through the reverse proxy it is public and says only whether the database
// answers, as { ok }. A direct caller (the container's health check, and any
// deploy tool or monitor that calls it on the loopback:
// src/lib/api/direct-caller.ts) also learns
// whether live updates work, by a notification of its own that must come back
// on the LISTEN connection, and whether the uploads tree can be read, each
// under `checks`, and `ok` is whether all three pass.
//
// The status is what the container's health check acts on: after a few 503s
// in a row the container is restarted. So it is 503 only for what a restart
// can bring back, the database connection and a wedged LISTEN connection. A
// restart cannot make the uploads tree readable, and would only cut every
// live stream again and again, so an unreadable tree answers 200 with `ok`
// false, which a deploy tool or monitor can act on. Nothing a direct caller
// learns names a player or a group, and a request through the proxy causes no
// notification.

export const dynamic = "force-dynamic";

const TIMEOUT_MS = 3000;

type Check = () => Promise<unknown>;

const checkDatabase: Check = () => db.execute(sql`SELECT 1`);

const checkLiveUpdates: Check = async () => {
  const notify = (channel: string, payload: string): Promise<unknown> => db.execute(sql`SELECT pg_notify(${channel}, ${payload})`);
  if (!(await liveUpdatesAnswer(notify, TIMEOUT_MS))) throw new Error("the notification did not come back");
};

const checkUploads: Check = () => access(uploadsDir(), constants.R_OK | constants.X_OK);

/** Whether the check succeeds within TIMEOUT_MS; a failure is logged with its name. */
async function passes(name: string, check: Check): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      check(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`no answer within ${TIMEOUT_MS} ms`)), TIMEOUT_MS);
      }),
    ]);
    return true;
  } catch (err) {
    const logged = loggableError(err);
    console.error(`[health] ${name} failed:`, logged === err && err instanceof Error ? err.message : logged);
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  if (!isDirectCaller(req.headers)) {
    const ok = await passes("database", checkDatabase);
    return NextResponse.json({ ok }, { status: ok ? 200 : 503 });
  }
  const [database, liveUpdates, uploads] = await Promise.all([
    passes("database", checkDatabase),
    passes("live updates", checkLiveUpdates),
    passes("uploads", checkUploads),
  ]);
  const alive = database && liveUpdates;
  return NextResponse.json(
    { ok: alive && uploads, checks: { database, liveUpdates, uploads } },
    { status: alive ? 200 : 503 },
  );
}
