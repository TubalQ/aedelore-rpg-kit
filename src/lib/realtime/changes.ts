import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { CodedHttpError } from "@/lib/api/http-error";
import { readCampaignChange } from "@/lib/db/queries/campaign-live";
import { loggableError } from "@/lib/db/loggable-error";
import { isShuttingDown, onShutdown } from "@/lib/realtime/shutdown";
import { CHANGE_TABLES, isChangeTable, isMembershipTable, type ChangeTable } from "@/lib/realtime/tables";

// ---------------------------------------------------------------------------
// Live updates. Postgres triggers (drizzle/0001_sync_with_prod.sql)
// NOTIFY "campaign X changed in table T" on aedelore_changes. One LISTEN
// connection per app process fans that out to the open SSE streams
// (/api/campaigns/[id]/events). Nothing but the table, its version and the
// campaign id travels: the browser refetches through the normal, authorized
// endpoints.
//
// A change is read once for the campaign, however many streams follow it:
// the table's new version and, for a change to who is in the
// campaign, which of the following users still may. Each stream then gets the
// change or, if its user may no longer follow, is told it is gone.
// ---------------------------------------------------------------------------

/** The channel the triggers notify on. */
export const CHANGES_CHANNEL = "aedelore_changes";

/**
 * The chat's own channel: a message
 * was sent or removed in a conversation. Kept apart from the table versions
 * above, which go to every follower of the campaign: a direct conversation's
 * signal goes only to the streams of its two people, the group's to all.
 */
export const CHAT_CHANNEL = "aedelore_chat";

export { CHANGE_TABLES };
export type { ChangeTable };
export interface CampaignChange {
  t: ChangeTable;
  c: number;
}

/** A change as a stream passes it on: the table and its version (null when it could not be read). */
export interface CampaignEvent {
  t: ChangeTable;
  v: string | null;
}

/** A chat signal: the campaign, the conversation, and its two people (null: the group). */
export interface ChatSignal {
  c: number;
  k: number;
  u: [string, string] | null;
}

/** An open stream of one user on one campaign. */
export interface Subscriber {
  userId: string;
  /** A change the user may see. */
  change: (event: CampaignEvent) => void;
  /** A conversation the user is in has a new or removed message (only its id travels). */
  chat?: (conversationId: number) => void;
  /** The user may no longer follow the campaign. */
  gone: () => void;
  /** Whether the user may still follow is unknown: the check failed. */
  failed: () => void;
}

interface Hub {
  listeners: Map<number, Set<Subscriber>>;
  /** The change being read per campaign and table, and whether another came meanwhile. */
  reading: Map<string, { again: boolean }>;
  started: Promise<void> | null;
  /** Health probes waiting for their own notification, by id (liveUpdatesAnswer). */
  probes: Map<string, () => void>;
}

// One hub per process, also across dev reloads and copies of this module in
// more than one server bundle: the probes are answered by whichever copy
// started the LISTEN, so they live here too.
const globalHub = globalThis as typeof globalThis & { __aedeloreChanges?: Hub };
const hub: Hub = (globalHub.__aedeloreChanges ??= { listeners: new Map(), reading: new Map(), started: null, probes: new Map() });
hub.reading ??= new Map();
hub.probes ??= new Map();

/** A NOTIFY payload, or null when it is not one of ours. */
export function parseChange(payload: string): CampaignChange | null {
  try {
    const v = JSON.parse(payload) as { t?: unknown; c?: unknown };
    if (typeof v.c !== "number" || !Number.isInteger(v.c)) return null;
    if (!isChangeTable(v.t)) return null;
    return { t: v.t, c: v.c };
  } catch {
    return null;
  }
}

const isWholeNumber = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);

/** A chat NOTIFY payload, or null when it is not one. */
export function parseChatSignal(payload: string): ChatSignal | null {
  try {
    const v = JSON.parse(payload) as { c?: unknown; k?: unknown; u?: unknown };
    if (!isWholeNumber(v.c) || !isWholeNumber(v.k)) return null;
    if (v.u === null) return { c: v.c, k: v.k, u: null };
    if (!Array.isArray(v.u) || v.u.length !== 2 || !v.u.every((id) => typeof id === "string")) return null;
    return { c: v.c, k: v.k, u: [v.u[0] as string, v.u[1] as string] };
  } catch {
    return null;
  }
}

/**
 * Hands a chat signal to the campaign's open streams whose user is in the
 * conversation: both people of a direct one, everyone for the group. Nothing
 * is read: the stream's user is a member (the stream ends when they are not),
 * and the page reads the conversation through the chat's own routes, which
 * check again.
 */
function deliverChat(signal: ChatSignal): void {
  const subscribers = hub.listeners.get(signal.c);
  if (!subscribers) return;
  for (const s of [...subscribers]) {
    if (signal.u === null || signal.u.includes(s.userId)) s.chat?.(signal.k);
  }
}

/** Reads the change once and hands it to the campaign's streams that were open when it was read. */
async function deliver(change: CampaignChange): Promise<void> {
  const subscribers = [...(hub.listeners.get(change.c) ?? [])];
  if (subscribers.length === 0) return;
  const membership = isMembershipTable(change.t);
  let read: Awaited<ReturnType<typeof readCampaignChange>> | null = null;
  try {
    read = await readCampaignChange(change.c, change.t, membership ? subscribers.map((s) => s.userId) : null);
  } catch (err) {
    console.error(`[live] reading a change to ${change.t} in campaign ${change.c} failed`, loggableError(err));
  }
  const open = hub.listeners.get(change.c);
  for (const s of subscribers) {
    if (!open?.has(s)) continue; // closed while the change was read
    if (!membership) s.change({ t: change.t, v: read?.version ?? null });
    // Unknown, so not sent on: the page reconnects, and the route checks again.
    else if (!read?.followers) s.failed();
    else if (read.followers.has(s.userId)) s.change({ t: change.t, v: read.version });
    else s.gone();
  }
}

/**
 * One read per campaign and table at a time. Changes that come while one is
 * read are read together once it is done, so that the version they get is
 * read after they were made.
 */
function dispatch(change: CampaignChange): void {
  if (!hub.listeners.get(change.c)?.size) return;
  const key = `${change.c}:${change.t}`;
  const reading = hub.reading.get(key);
  if (reading) {
    reading.again = true;
    return;
  }
  const state = { again: false };
  hub.reading.set(key, state);
  void (async () => {
    try {
      do {
        state.again = false;
        await deliver(change);
      } while (state.again);
    } finally {
      hub.reading.delete(key);
    }
  })().catch((err: unknown) => console.error(`[live] a change to ${change.t} in campaign ${change.c} was not passed on`, loggableError(err)));
}

/** A health probe's notification answers its probe; anything else is ignored. */
function answerProbe(payload: string): void {
  try {
    const v = JSON.parse(payload) as { probe?: unknown };
    if (typeof v.probe === "string") hub.probes.get(v.probe)?.();
  } catch {
    // Not JSON: no notification of ours.
  }
}

function start(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) return Promise.reject(new Error("DATABASE_URL is required for live updates"));
  // Its own connection: LISTEN holds it. postgres-js reconnects and listens
  // again by itself after a drop. It does not get the statement and
  // idle-in-transaction limits of the app's pool (src/lib/db/client.ts):
  // neither applies to a connection that waits idle for notifications, and an
  // idle_session_timeout would close it between them.
  const sql = postgres(url, { max: 1, idle_timeout: 0 });
  // Both channels on the one connection postgres.js keeps for LISTEN.
  const chat = sql.listen(CHAT_CHANNEL, (payload) => {
    const signal = parseChatSignal(payload);
    if (signal) deliverChat(signal);
  });
  const changes = sql.listen(CHANGES_CHANNEL, (payload) => {
    const change = parseChange(payload);
    if (change) dispatch(change);
    else answerProbe(payload);
  });
  return Promise.all([chat, changes]).then(() => undefined);
}

/** The LISTEN connection, opened by the first caller. */
function listening(): Promise<void> {
  if (!hub.started) {
    hub.started = start().catch((err: unknown) => {
      hub.started = null; // the next caller tries again
      throw err;
    });
  }
  return hub.started;
}

/**
 * Do live updates reach this process? A notification of its own, sent with
 * `notify` through the app's pool, must come back on the LISTEN connection
 * within `timeoutMs`. That fails when the connection is gone or wedged, which
 * leaves every open stream silent. Opens the LISTEN connection if no stream
 * has yet, as the first stream would. Throws when the notification cannot be
 * sent or the connection cannot be opened. For the health check.
 */
export async function liveUpdatesAnswer(
  notify: (channel: string, payload: string) => Promise<unknown>,
  timeoutMs: number,
): Promise<boolean> {
  const id = randomUUID();
  const back = new Promise<void>((resolve) => {
    hub.probes.set(id, resolve);
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), timeoutMs);
  });
  const roundTrip = async (): Promise<true> => {
    await listening();
    await notify(CHANGES_CHANNEL, JSON.stringify({ probe: id }));
    await back;
    return true;
  };
  try {
    return await Promise.race([roundTrip(), late]);
  } finally {
    clearTimeout(timer);
    hub.probes.delete(id);
  }
}

/** Hands `subscriber` each change to the campaign; returns the unsubscribe. */
export async function subscribeCampaign(campaignId: number, subscriber: Subscriber): Promise<() => void> {
  await listening();
  let set = hub.listeners.get(campaignId);
  if (!set) hub.listeners.set(campaignId, (set = new Set()));
  set.add(subscriber);
  return () => {
    set.delete(subscriber);
    if (set.size === 0 && hub.listeners.get(campaignId) === set) hub.listeners.delete(campaignId);
  };
}

// ---------------------------------------------------------------------------
// Open streams. Each holds a socket here and one through
// Traefik, a heartbeat timer and a listener, so one account must not be able
// to open them without end. When the app is told to stop, every stream is
// ended at once, so that Next's graceful stop can finish (shutdown.ts).
// ---------------------------------------------------------------------------

/** Open streams per account (a tab holds one per campaign) and in the process. */
export const STREAM_CAPS = { perUser: 20, total: 1000 } as const;

interface OpenStream {
  userId: string;
  end: () => void;
}

interface Streams {
  open: Set<OpenStream>;
  perUser: Map<string, number>;
  hooked: boolean;
}

const globalStreams = globalThis as typeof globalThis & { __aedeloreStreams?: Streams };
const streams: Streams = (globalStreams.__aedeloreStreams ??= { open: new Set(), perUser: new Map(), hooked: false });

function endAllStreams(): void {
  for (const stream of [...streams.open]) stream.end();
}

/**
 * Counts a new stream for the user and returns its release, which must run
 * when the stream closes. Refuses with 429 above the per-user cap, and with
 * 503 above the total or while the app stops. `end` is called if the app
 * stops while the stream is open.
 */
export function claimStream(userId: string, end: () => void): () => void {
  if (!streams.hooked) {
    streams.hooked = true;
    onShutdown(endAllStreams);
  }
  if (isShuttingDown() || streams.open.size >= STREAM_CAPS.total) throw new CodedHttpError(503, "liveUpdatesBusy");
  const held = streams.perUser.get(userId) ?? 0;
  if (held >= STREAM_CAPS.perUser) throw new CodedHttpError(429, "tooManyLiveStreams", { max: STREAM_CAPS.perUser });
  const stream: OpenStream = { userId, end };
  streams.open.add(stream);
  streams.perUser.set(userId, held + 1);
  return () => {
    if (!streams.open.delete(stream)) return;
    const left = (streams.perUser.get(userId) ?? 1) - 1;
    if (left > 0) streams.perUser.set(userId, left);
    else streams.perUser.delete(userId);
  };
}
