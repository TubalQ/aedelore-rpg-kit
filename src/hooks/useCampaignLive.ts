"use client";

import { useEffect } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { CHANGE_TABLES, isChangeTable, type ChangeTable } from "@/lib/realtime/tables";
import { refreshChat } from "@/hooks/useChat";
import { setLive } from "@/hooks/live-streams";

// ---------------------------------------------------------------------------
// Live updates: one EventSource per open campaign, shared by every
// component that follows it. An event only says which table changed, and its
// version; the queries that show it are invalidated, so they refetch through
// their own endpoints right away instead of on the next poll. The polls stay
// as the fallback when the stream is down: while it is healthy they slow
// to a safety net (livePollMs).
//
// The versions: "ready" carries every table's, and each event its
// table's. The hook keeps the newest version the server has told it of, and
// the version the loaded data is known to have, which a table gets when a
// refetch that started after the server told it of that version is done.
// On a reconnect only the tables whose two differ are refetched, so pages
// that connect again after a restart, with nothing changed, ask for nothing.
//
// The chat is no table: "chat" says a conversation the user is in has
// a new or removed message, and the chat's queries are refetched. They are
// also refetched when someone joins or leaves (the people to write to),
// when the campaign's row changes (the DM may have paused the chat or turned
// it back on: the summary says which) and after a reconnect (a message may
// have come meanwhile), while the chat is shown at all.
// ---------------------------------------------------------------------------

type Table = ChangeTable;
type Timer = ReturnType<typeof setTimeout>;

interface Stream {
  source: EventSource;
  users: number;
  pending: Set<Table | "all">;
  timer: Timer | null;
  /** A refetch of the chat waiting for its turn (one per burst, as for the tables). */
  chatTimer: Timer | null;
  /** When the burst's last chat signal came (0: refetch whatever was loaded). */
  chatSince: number;
  /** The burst's refetch takes the summary too, beside an open conversation. */
  chatSummary: boolean;
  /** Has been connected once: the next "ready" is a reconnect and catches up. */
  connected: boolean;
  /** Seeded (see remembered): when the last stream's last follower left, until the first "ready" (0: not seeded). */
  leftAt: number;
  /** The server said this campaign is no longer the user's to follow. */
  gone: boolean;
  /** Connections in a row that failed or did not stay open, and the timer for the next own try. */
  attempts: number;
  retry: Timer | null;
  /** Runs out when the current connection has stayed open HEALTHY_MS. */
  healthy: Timer | null;
  /** When a catch-up last refetched, and one waiting for its turn. */
  caughtUpAt: number;
  catchUp: Timer | null;
  /** Per table, the newest version the server has told of (null: not known). */
  latest: Map<Table, string | null>;
  /** Per table, the version the loaded data is known to have. */
  known: Map<Table, string>;
}

const streams = new Map<number, Stream>();

/** A closed stream's versions (Stream.latest, Stream.known), and when its last follower left. */
interface Remembered {
  latest: Map<Table, string | null>;
  known: Map<Table, string>;
  at: number;
}

// Per query cache, the versions of each campaign whose pages were left. Coming
// back while the cached queries are still fresh refetches nothing on mount,
// so the new stream starts from these: its first "ready" is a reconnect,
// and what moved while nobody listened is refetched.
const remembered = new WeakMap<QueryClient, Map<number, Remembered>>();

/** How long the cache's queries stay fresh, so that coming back loads nothing (staleTime; providers.tsx sets it). */
function freshMs(qc: QueryClient): number {
  const staleTime = qc.getDefaultOptions().queries?.staleTime;
  if (staleTime === undefined) return 0;
  return typeof staleTime === "number" ? staleTime : Infinity;
}

/** The versions a stream left for this cache, if its queries can still be fresh; taken, so they seed one stream. */
function takeRemembered(qc: QueryClient, campaignId: number): Remembered | null {
  const byCampaign = remembered.get(qc);
  const before = byCampaign?.get(campaignId);
  if (!byCampaign || !before) return null;
  byCampaign.delete(campaignId);
  return Date.now() - before.at < freshMs(qc) ? before : null;
}

function remember(qc: QueryClient, campaignId: number, stream: Stream): void {
  let byCampaign = remembered.get(qc);
  if (!byCampaign) {
    byCampaign = new Map();
    remembered.set(qc, byCampaign);
  }
  byCampaign.set(campaignId, { latest: stream.latest, known: stream.known, at: Date.now() });
}

// Campaigns this tab is deleting: the "gone" their stream gets meanwhile is
// that delete (see expectGone).
const deleting = new Set<number>();

// Several changes in a burst (an autosave touches a row once per save) become one refetch.
const DEBOUNCE_MS = 250;
/** A burst of chat messages is one refetch: players at one table share an address and its request limit. */
const CHAT_DEBOUNCE_MS = 600;
/**
 * A seeded stream refetches the shown chat on its first "ready" only when
 * nobody listened for at least this long. A page change within the campaign
 * (its page to a sheet) closes the stream and opens a new one well within
 * it, and the dock's chat stays shown: refetching it then was one request
 * per click. A message in such a gap comes with the chat's poll.
 */
const CHAT_GAP_MS = 5_000;

// A connection counts as working once it has stayed open this long. A stream
// that something on the way cuts after a second still says "ready" each time
// (once 1,197 streams of 35 bytes from one tab in two hours), so "ready"
// alone does not reset the pause between tries.
const HEALTHY_MS = 30_000;

// The browser retries a dropped stream by itself, 5 s later. After this many
// failed or short connections in a row the hook closes it, and opens it again
// itself with a growing pause; the polls carry the page in between.
const SHORT_LIVED_LIMIT = 3;

// A reconnect refetches what changed while it was away, at most once per this.
// One that comes sooner waits for its turn.
const CATCH_UP_MS = 30_000;

/**
 * The query keys to refetch for changes to these tables in the campaign: only
 * what shows that table, so a burst of changes stays a few requests (a broad
 * refetch of everything hit the per-IP rate limit in testing).
 */
export function keysFor(campaignId: number, tables: Iterable<Table | "all">): (readonly unknown[])[] {
  const c = (...rest: string[]): readonly unknown[] => ["campaigns", campaignId, ...rest];
  const byTable: Record<Table, (readonly unknown[])[]> = {
    // A session shows its characters' current names and who holds each item
    // (toHydratedRows reads both from characters), so the session editor
    // follows a rename, a pick-up or a hand-over too.
    characters: [c("characters"), c("player-view"), ["characters"], ["sessions"]],
    game_sessions: [c("sessions"), c("player-view"), ["sessions"]],
    // Joining or leaving brings or takes characters, which sessions show.
    campaign_players: [c("players"), c("characters"), c("player-view"), ["campaigns"], ["sessions"]],
    campaign_bans: [c("excluded"), c("player-view")],
    // A stash entry also holds its price, stock and tick in the custom shop,
    // which the shop's state carries: a purchase or the DM's edit updates it.
    campaign_items: [c("stash"), c("player-view"), c("shop"), ["sessions"], ["characters"]],
    // The campaign's row also holds its shop, which the players' sheets
    // follow, and the name and description the players' view shows.
    campaigns: [c(), c("shop"), c("player-view"), ["campaigns"]],
    // An offer to hand the campaign over: the list carries it, for the DM and the member.
    campaign_transfers: [["campaigns"]],
    // The open shop's stock (a purchase takes from it, a new visit rolls it)
    // and the visit's haggles: the shop's state carries both, the DM's log the haggles.
    campaign_shop_stock: [c("shop")],
    campaign_shop_haggles: [c("shop"), c("characters", "shop-log")],
  };
  const set = new Set(tables);
  if (set.has("all")) return [c(), ["campaigns"], ["sessions"], ["characters"]];
  const seen = new Map<string, readonly unknown[]>();
  for (const t of set) for (const k of byTable[t as Table] ?? []) seen.set(JSON.stringify(k), k);
  return [...seen.values()];
}

export interface Invalidation {
  queryKey: readonly unknown[];
  exact: boolean;
}

/**
 * After "gone" the campaign's own endpoints answer 404 (handed over, removed,
 * trashed), so they are not asked again: the user's campaign list, which says
 * what the page shows, the player view, which says in words that the user is
 * no longer a member, and what lives outside the campaign (the user's own
 * characters and sessions). Refetching everything was five 404s in a row.
 */
function goneInvalidations(campaignId: number, tables: readonly (Table | "all")[]): Invalidation[] {
  const own = (key: readonly unknown[]): boolean => key[0] === "campaigns" && key[1] === campaignId;
  const keys = tables.includes("all") ? [["campaigns"], ["sessions"], ["characters"]] : keysFor(campaignId, tables).filter((k) => !own(k));
  const seen = new Map<string, readonly unknown[]>();
  for (const k of [...keys, ["campaigns"], ["campaigns", campaignId, "player-view"]]) seen.set(JSON.stringify(k), k);
  return [...seen.values()].map((queryKey) => ({ queryKey, exact: queryKey.length === 1 && queryKey[0] === "campaigns" }));
}

/**
 * The invalidations for changes to these tables: keysFor, without a key that
 * a broader one already covers. Both would match the same query, which was
 * then fetched twice, the first request cancelled by the second.
 * After "gone", only what still answers (goneInvalidations).
 */
export function invalidationsFor(campaignId: number, tables: readonly (Table | "all")[], gone = false): Invalidation[] {
  if (gone) return goneInvalidations(campaignId, tables);
  const all = tables.includes("all");
  const list = keysFor(campaignId, tables).map((queryKey) => ({
    queryKey,
    // ["campaigns"] and ["campaigns", id] mean exactly those (list, detail),
    // except on a catch-up, which covers everything in the campaign.
    exact: !all && queryKey.length <= 2 && queryKey[0] === "campaigns",
  }));
  const covers = (broad: Invalidation, key: readonly unknown[]): boolean =>
    !broad.exact && broad.queryKey.length < key.length && broad.queryKey.every((part, i) => part === key[i]);
  return list.filter((inv) => !list.some((other) => covers(other, inv.queryKey)));
}

/** Whether every shown query these invalidations cover has data fetched since `since`. */
function refreshedSince(qc: QueryClient, invalidations: readonly Invalidation[], since: number): boolean {
  return invalidations.every((filters) =>
    qc.getQueryCache().findAll({ ...filters, type: "active" }).every((q) => q.state.status === "success" && q.state.dataUpdatedAt >= since),
  );
}

async function flush(qc: QueryClient, campaignId: number, stream: Stream, recheck = false): Promise<void> {
  stream.timer = null;
  const tables = [...stream.pending];
  stream.pending.clear();
  const expected = new Map((tables.includes("all") ? [...CHANGE_TABLES] : tables.filter(isChangeTable)).map((t) => [t, stream.latest.get(t) ?? null]));
  const invalidations = invalidationsFor(campaignId, tables, stream.gone);
  const startedAt = Date.now();
  // A refetch already on its way is kept, not cancelled and sent again: a
  // cancelled one shows as a 499 at the proxy and its data never comes. It may have been read before the change, though, so once it is
  // back the tables are refetched once more (a recheck, which needs no
  // recheck of its own: whatever is on its way then started after the
  // change). Until then the data's version stays unknown.
  const onItsWay = invalidations.some((filters) => qc.isFetching(filters) > 0);
  await Promise.all(invalidations.map((filters) => qc.invalidateQueries(filters, { cancelRefetch: false })));
  if (onItsWay) {
    if (!recheck && !stream.gone && stream.users > 0) {
      for (const t of tables) stream.pending.add(t);
      stream.timer ??= setTimeout(() => void flush(qc, campaignId, stream, true), DEBOUNCE_MS);
    }
    return;
  }
  if (!refreshedSince(qc, invalidations, startedAt)) return;
  for (const [t, v] of expected) if (v !== null && stream.latest.get(t) === v) stream.known.set(t, v);
}

/**
 * Refetches what the chat shows, once per burst, when the chat is shown
 * (refreshChat: one request for an open chat). `signal`: a message signal,
 * after which a query loaded since the last one is left alone (the sender's
 * own refetch after a send, for one); a join, leave or reconnect refetches.
 * `summary`: the summary is refetched too (refreshChat).
 */
function queueChat(qc: QueryClient, campaignId: number, stream: Stream, signal = false, summary = false): void {
  stream.chatSince = signal ? Date.now() : 0;
  stream.chatSummary ||= summary;
  stream.chatTimer ??= setTimeout(() => {
    stream.chatTimer = null;
    const withSummary = stream.chatSummary;
    stream.chatSummary = false;
    // A refetch already on its way may have read before the message: it is
    // sent again (unlike the tables' refetches), or the message would wait
    // for the next poll.
    refreshChat(qc, campaignId, stream.chatSince, withSummary);
  }, CHAT_DEBOUNCE_MS);
}

/** The tables whose loaded data may be older than what the server has told of. */
function staleTables(stream: Stream): Table[] {
  return CHANGE_TABLES.filter((t) => {
    const latest = stream.latest.get(t);
    return latest == null || stream.known.get(t) !== latest;
  });
}

/** The versions in a "ready", or null from a server that sends none. */
function readyVersions(data: string): Map<Table, string> | null {
  try {
    const v = (JSON.parse(data) as { v?: unknown }).v;
    if (typeof v !== "object" || v === null) return null;
    const versions = new Map<Table, string>();
    for (const [t, version] of Object.entries(v)) if (isChangeTable(t) && typeof version === "string") versions.set(t, version);
    return versions;
  } catch {
    return null;
  }
}

// The browser reconnects by itself after a dropped connection, but not after
// an HTTP error answer (a 502 while the app restarts, a 429, a 401): then the
// EventSource is closed for good. So it is opened again here, with a
// growing pause. The polls cover the time in between.
const RECONNECT_MS = [2000, 5000, 15000, 30000, 60000];

const openSource = (campaignId: number): EventSource => new EventSource(`/api/campaigns/${campaignId}/events`);

function clear(timer: Timer | null): null {
  if (timer) clearTimeout(timer);
  return null;
}

/** Wires the stream's current source to the query cache. */
function listen(qc: QueryClient, campaignId: number, stream: Stream): void {
  const source = stream.source;
  const queue = (table: Table | "all"): void => {
    stream.pending.add(table);
    stream.timer ??= setTimeout(() => void flush(qc, campaignId, stream), DEBOUNCE_MS);
  };
  const catchUp = (): void => {
    if (stream.catchUp || staleTables(stream).length === 0) return;
    const run = (): void => {
      stream.catchUp = null;
      // Asked again: what came meanwhile may have been refetched already.
      const stale = staleTables(stream);
      if (stale.length === 0) return;
      stream.caughtUpAt = Date.now();
      if (stale.length === CHANGE_TABLES.length) queue("all");
      else for (const t of stale) queue(t);
    };
    const wait = stream.caughtUpAt + CATCH_UP_MS - Date.now();
    if (wait > 0) stream.catchUp = setTimeout(run, wait);
    else run();
  };
  source.onmessage = (e: MessageEvent<string>) => {
    try {
      const { t, v } = JSON.parse(e.data) as { t?: unknown; v?: unknown };
      if (isChangeTable(t)) {
        // The loaded data is older than this change until its refetch is done.
        stream.known.delete(t);
        stream.latest.set(t, typeof v === "string" ? v : null);
        queue(t);
        if (t === "campaign_players") queueChat(qc, campaignId, stream);
        if (t === "campaigns") queueChat(qc, campaignId, stream, false, true);
      } else {
        queue("all");
      }
    } catch {
      queue("all");
    }
  };
  // On a reconnect: catch up on what changed while not listening, the
  // tables whose version moved. The first "ready" comes right after the page
  // loaded its data, so refetching then only doubled the requests (429 when
  // two tabs reloaded at once): its versions are taken as the data's.
  source.addEventListener("ready", (e: MessageEvent<string>) => {
    clear(stream.healthy);
    stream.healthy = setTimeout(() => {
      stream.healthy = null;
      stream.attempts = 0;
      if (stream.source === source && !stream.gone) setLive(campaignId, true);
    }, HEALTHY_MS);
    const versions = readyVersions(e.data);
    for (const t of CHANGE_TABLES) stream.latest.set(t, versions?.get(t) ?? null);
    if (!stream.connected) {
      for (const [t, v] of versions ?? []) stream.known.set(t, v);
      stream.connected = true;
      return;
    }
    const leftAt = stream.leftAt;
    stream.leftAt = 0;
    catchUp();
    if (leftAt === 0 || Date.now() - leftAt >= CHAT_GAP_MS) queueChat(qc, campaignId, stream);
  });
  source.addEventListener("chat", () => queueChat(qc, campaignId, stream, true));
  // No longer allowed to follow (removed, handed over, campaign trashed):
  // stop, and refetch once what still answers (goneInvalidations); changes
  // queued just before are refetched the same way. Not when this tab deleted
  // the campaign: its page is on the way to the list, and every refetch of
  // the campaign was a 404.
  source.addEventListener("gone", () => {
    stream.gone = true;
    stream.healthy = clear(stream.healthy);
    setLive(campaignId, false);
    source.close();
    if (!deleting.has(campaignId)) queue("all");
  });
  source.onerror = () => {
    if (stream.source !== source) return;
    stream.healthy = clear(stream.healthy);
    setLive(campaignId, false);
    if (stream.gone || stream.users <= 0 || stream.retry) return;
    stream.attempts += 1;
    // CONNECTING: the browser is already retrying, which is fine for a
    // connection that dropped now and then. CLOSED: it gave up.
    if (source.readyState !== EventSource.CLOSED && stream.attempts < SHORT_LIVED_LIMIT) return;
    source.close();
    const delay = RECONNECT_MS[Math.min(stream.attempts - 1, RECONNECT_MS.length - 1)];
    stream.retry = setTimeout(() => {
      stream.retry = null;
      if (stream.users <= 0 || stream.source !== source) return;
      stream.source = openSource(campaignId);
      listen(qc, campaignId, stream);
    }, delay);
  };
}

/** This tab is deleting the campaign: the "gone" its stream gets before the answer refetches nothing. */
export function expectGone(campaignId: number): void {
  deleting.add(campaignId);
}

/**
 * The delete has answered. Deleted: the stream stops now, and what it had
 * queued is dropped, so nothing refetches the campaign while its page is still
 * on screen. Not deleted: it goes on as before. The page closes it for good
 * when it unmounts, as always.
 */
export function settleGone(campaignId: number, deleted: boolean): void {
  deleting.delete(campaignId);
  const stream = streams.get(campaignId);
  if (!deleted || !stream) return;
  stream.gone = true;
  stream.pending.clear();
  stream.timer = clear(stream.timer);
  stream.chatTimer = clear(stream.chatTimer);
  stream.retry = clear(stream.retry);
  stream.healthy = clear(stream.healthy);
  stream.catchUp = clear(stream.catchUp);
  stream.source.close();
  setLive(campaignId, false);
}

/** Follow a campaign live while the component is mounted. 0 or less: nothing. */
export function useCampaignLive(campaignId: number | null | undefined): void {
  const qc = useQueryClient();
  useEffect(() => {
    if (!campaignId || campaignId <= 0 || typeof EventSource === "undefined") return;
    let stream = streams.get(campaignId);
    if (!stream) {
      const before = takeRemembered(qc, campaignId);
      stream = {
        source: openSource(campaignId),
        users: 0,
        pending: new Set(),
        timer: null,
        chatTimer: null,
        chatSince: 0,
        chatSummary: false,
        // Seeded: the first "ready" catches up like a reconnect.
        connected: before !== null,
        leftAt: before?.at ?? 0,
        gone: false,
        attempts: 0,
        retry: null,
        healthy: null,
        caughtUpAt: -Infinity,
        catchUp: null,
        // The same maps: a refetch the last stream left running still counts.
        latest: before?.latest ?? new Map(),
        known: before?.known ?? new Map(),
      };
      streams.set(campaignId, stream);
      listen(qc, campaignId, stream);
    } else if (stream.source.readyState === EventSource.CLOSED && !stream.retry) {
      // Closed after "gone", and someone follows the campaign again (rejoined).
      stream.gone = false;
      stream.source = openSource(campaignId);
      listen(qc, campaignId, stream);
    }
    stream.users += 1;
    const mine = stream;
    return () => {
      mine.users -= 1;
      if (mine.users > 0) return;
      mine.timer = clear(mine.timer);
      // A change still in the burst's pause is refetched now, not dropped:
      // a page that is not following the campaign may show it from the cache.
      if (mine.pending.size > 0) void flush(qc, campaignId, mine);
      mine.chatTimer = clear(mine.chatTimer);
      mine.retry = clear(mine.retry);
      mine.healthy = clear(mine.healthy);
      mine.catchUp = clear(mine.catchUp);
      mine.source.close();
      if (streams.get(campaignId) === mine) {
        streams.delete(campaignId);
        setLive(campaignId, false);
        // Only versions a "ready" gave: without one nothing is known of the data.
        if (mine.connected) remember(qc, campaignId, mine);
      }
    };
  }, [campaignId, qc]);
}
