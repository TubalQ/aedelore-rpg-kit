// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider, QueryObserver } from "@tanstack/react-query";
import { invalidationsFor, keysFor, useCampaignLive } from "./useCampaignLive";
import { markChatFetch } from "./useChat";
import { LIVE_SAFETY_POLL_MS, livePollMs, useLiveStreams } from "./live-streams";

// After an HTTP error answer (502 during a restart, 429, 401) the
// browser closes an EventSource for good. The hook opens it again.

class FakeEventSource {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  static all: FakeEventSource[] = [];
  readyState = FakeEventSource.CONNECTING;
  onmessage: ((e: MessageEvent<string>) => void) | null = null;
  onerror: (() => void) | null = null;
  private listeners = new Map<string, (e: MessageEvent<string>) => void>();
  constructor(readonly url: string) {
    FakeEventSource.all.push(this);
  }
  addEventListener(type: string, fn: (e: MessageEvent<string>) => void): void {
    this.listeners.set(type, fn);
  }
  close(): void {
    this.readyState = FakeEventSource.CLOSED;
  }
  /** A named event; "ready" from a server that sends no versions unless given. */
  emit(type: string, data = "{}"): void {
    this.listeners.get(type)?.(new MessageEvent(type, { data }));
  }
  /** A change: {"t": table, "v": version}. */
  message(data: unknown): void {
    this.onmessage?.(new MessageEvent("message", { data: JSON.stringify(data) }));
  }
  /** The server answered with an HTTP error: the browser gives up. */
  failForGood(): void {
    this.readyState = FakeEventSource.CLOSED;
    this.onerror?.();
  }
  /** The connection dropped: the browser retries by itself. */
  drop(): void {
    this.readyState = FakeEventSource.CONNECTING;
    this.onerror?.();
  }
}

function Follower({ id }: { id: number }): null {
  useCampaignLive(id);
  return null;
}

describe("useCampaignLive reconnects", () => {
  let root: Root;
  let qc: QueryClient;
  const last = () => FakeEventSource.all[FakeEventSource.all.length - 1];

  beforeEach(() => {
    vi.useFakeTimers();
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    FakeEventSource.all = [];
    vi.stubGlobal("EventSource", FakeEventSource);
    qc = new QueryClient();
    root = createRoot(document.createElement("div"));
    act(() => root.render(createElement(QueryClientProvider, { client: qc }, createElement(Follower, { id: 7 }))));
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("opens the stream again after the browser gave up, and catches up", () => {
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    expect(FakeEventSource.all).toHaveLength(1);
    last().emit("ready");

    last().failForGood();
    expect(FakeEventSource.all).toHaveLength(1);
    vi.advanceTimersByTime(2000);
    expect(FakeEventSource.all).toHaveLength(2);
    expect(last().url).toBe("/api/campaigns/7/events");

    // Connected again: everything in the campaign is refetched once.
    last().emit("ready");
    vi.advanceTimersByTime(300);
    expect(invalidate).toHaveBeenCalled();
  });

  it("waits longer for each failed try", () => {
    last().failForGood();
    vi.advanceTimersByTime(2000);
    expect(FakeEventSource.all).toHaveLength(2);
    last().failForGood();
    vi.advanceTimersByTime(2000);
    expect(FakeEventSource.all).toHaveLength(2);
    vi.advanceTimersByTime(3000);
    expect(FakeEventSource.all).toHaveLength(3);
  });

  it("leaves a dropped connection to the browser", () => {
    last().drop();
    vi.advanceTimersByTime(120_000);
    expect(FakeEventSource.all).toHaveLength(1);
  });

  it("does not reopen after the server said the campaign is gone", () => {
    last().emit("gone");
    last().onerror?.();
    vi.advanceTimersByTime(120_000);
    expect(FakeEventSource.all).toHaveLength(1);
  });

  it("stops trying when nobody follows the campaign any more", () => {
    last().failForGood();
    act(() => root.unmount());
    vi.advanceTimersByTime(120_000);
    expect(FakeEventSource.all).toHaveLength(1);
    // afterEach unmounts again: give it a mounted root.
    root = createRoot(document.createElement("div"));
  });
});

// While a campaign's stream is healthy (open 30 s), its queries poll only as
// a slow safety net; when it drops they poll as before.
describe("useCampaignLive and the polls", () => {
  let root: Root;
  // The live version each render of a caller of useLiveStreams saw.
  const seen: number[] = [];
  const latestSeen = (): number | undefined => seen[seen.length - 1];
  const last = () => FakeEventSource.all[FakeEventSource.all.length - 1];

  function Watcher(): null {
    const version = useLiveStreams();
    useEffect(() => {
      seen.push(version);
    }, [version]);
    return null;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    FakeEventSource.all = [];
    seen.length = 0;
    vi.stubGlobal("EventSource", FakeEventSource);
    root = createRoot(document.createElement("div"));
    act(() =>
      root.render(createElement(QueryClientProvider, { client: new QueryClient() }, createElement(Follower, { id: 7 }), createElement(Watcher))),
    );
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("slows the polls once the stream has stayed open, and restores them when it drops", () => {
    expect(livePollMs(7, 10_000)).toBe(10_000);
    act(() => last().emit("ready"));
    act(() => vi.advanceTimersByTime(29_000));
    expect(livePollMs(7, 10_000)).toBe(10_000);
    const before = latestSeen();
    act(() => vi.advanceTimersByTime(1_000));
    expect(livePollMs(7, 10_000)).toBe(LIVE_SAFETY_POLL_MS);
    // Another campaign, or none (a sheet outside a campaign), polls as always.
    expect(livePollMs(8, 10_000)).toBe(10_000);
    expect(livePollMs(null, 30_000)).toBe(30_000);
    // The callers re-render, so their refetchInterval is computed again.
    expect(latestSeen()).not.toBe(before);

    const healthy = latestSeen();
    act(() => last().drop());
    expect(livePollMs(7, 10_000)).toBe(10_000);
    expect(latestSeen()).not.toBe(healthy);
  });

  it("does not count a stream that keeps dying as healthy", () => {
    for (let i = 0; i < 5; i++) {
      act(() => last().emit("ready"));
      act(() => vi.advanceTimersByTime(5_000));
      act(() => last().drop());
    }
    expect(livePollMs(7, 10_000)).toBe(10_000);
  });

  it("polls as before when nobody follows the campaign any more", () => {
    act(() => last().emit("ready"));
    act(() => vi.advanceTimersByTime(30_000));
    expect(livePollMs(7, 10_000)).toBe(LIVE_SAFETY_POLL_MS);
    act(() => root.unmount());
    expect(livePollMs(7, 10_000)).toBe(10_000);
    root = createRoot(document.createElement("div"));
  });
});

// A stream that something on the way cuts a second after it
// opened says "ready" every time. That alone must not reset the pause, and
// every reconnect must not refetch the whole campaign.
describe("useCampaignLive with streams that die fast", () => {
  let root: Root;
  let qc: QueryClient;
  const last = () => FakeEventSource.all[FakeEventSource.all.length - 1];
  /** Invalidations of a catch-up (everything in the campaign). */
  const catchUps = (spy: { mock: { calls: unknown[][] } }): number =>
    spy.mock.calls.filter(([filters]) => JSON.stringify(filters) === JSON.stringify({ queryKey: ["campaigns"], exact: false })).length;

  beforeEach(() => {
    vi.useFakeTimers();
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    FakeEventSource.all = [];
    vi.stubGlobal("EventSource", FakeEventSource);
    qc = new QueryClient();
    root = createRoot(document.createElement("div"));
    act(() => root.render(createElement(QueryClientProvider, { client: qc }, createElement(Follower, { id: 7 }))));
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("does not take 'ready' as a working connection", () => {
    last().failForGood();
    vi.advanceTimersByTime(2000);
    expect(FakeEventSource.all).toHaveLength(2);
    last().emit("ready");
    last().failForGood();
    // Still the second failure in a row: 5 s, not 2 s again.
    vi.advanceTimersByTime(2000);
    expect(FakeEventSource.all).toHaveLength(2);
    vi.advanceTimersByTime(3000);
    expect(FakeEventSource.all).toHaveLength(3);
  });

  it("stops the browser's own retries when streams keep dying, and waits longer each time", () => {
    const first = last();
    for (let i = 0; i < 2; i++) {
      first.emit("ready");
      vi.advanceTimersByTime(1000);
      first.drop();
      expect(first.readyState).toBe(FakeEventSource.CONNECTING);
    }
    first.emit("ready");
    vi.advanceTimersByTime(1000);
    first.drop();
    // The third short one in a row: closed, and the hook tries again itself.
    expect(first.readyState).toBe(FakeEventSource.CLOSED);
    vi.advanceTimersByTime(14_999);
    expect(FakeEventSource.all).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeEventSource.all).toHaveLength(2);

    last().emit("ready");
    vi.advanceTimersByTime(1000);
    last().drop();
    expect(last().readyState).toBe(FakeEventSource.CLOSED);
    vi.advanceTimersByTime(29_999);
    expect(FakeEventSource.all).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(FakeEventSource.all).toHaveLength(3);
  });

  it("counts a connection that stayed open 30 s as working", () => {
    for (let i = 0; i < 5; i++) {
      last().emit("ready");
      vi.advanceTimersByTime(30_000);
      last().drop();
    }
    expect(FakeEventSource.all).toHaveLength(1);
    expect(last().readyState).toBe(FakeEventSource.CONNECTING);

    // And the pause after an HTTP error starts from the shortest again.
    last().emit("ready");
    vi.advanceTimersByTime(30_000);
    last().failForGood();
    vi.advanceTimersByTime(2000);
    expect(FakeEventSource.all).toHaveLength(2);
  });

  it("catches up at most once per 30 s, and the one that waited comes after", () => {
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    last().emit("ready");
    vi.advanceTimersByTime(300);
    expect(catchUps(invalidate)).toBe(0); // the page has just loaded its data

    // A reconnect: everything is refetched once, right away.
    last().drop();
    vi.advanceTimersByTime(5000);
    last().emit("ready");
    vi.advanceTimersByTime(300);
    expect(catchUps(invalidate)).toBe(1);

    // Another one 6 s later waits for its turn.
    vi.advanceTimersByTime(1000);
    last().drop();
    vi.advanceTimersByTime(5000);
    last().emit("ready");
    vi.advanceTimersByTime(300);
    expect(catchUps(invalidate)).toBe(1);
    vi.advanceTimersByTime(30_000);
    expect(catchUps(invalidate)).toBe(2);
  });

  it("fetches a campaign query once on a catch-up, and keeps a refetch that is on its way", async () => {
    let fetches = 0;
    const observer = new QueryObserver(qc, {
      queryKey: ["campaigns", 7],
      queryFn: async () => {
        fetches += 1;
        await new Promise((r) => setTimeout(r, 100));
        return { id: 7 };
      },
    });
    const unsubscribe = observer.subscribe(() => {});
    await vi.advanceTimersByTimeAsync(200);
    expect(fetches).toBe(1);
    const invalidate = vi.spyOn(qc, "invalidateQueries");

    last().emit("ready");
    last().failForGood();
    await vi.advanceTimersByTimeAsync(2000);
    last().emit("ready");
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetches).toBe(2);
    for (const [, options] of invalidate.mock.calls) expect(options).toEqual({ cancelRefetch: false });
    unsubscribe();
  });
});

describe("invalidationsFor", () => {
  it("drops a key that a broader key covers", () => {
    expect(invalidationsFor(7, ["all"])).toEqual([
      { queryKey: ["campaigns"], exact: false },
      { queryKey: ["sessions"], exact: false },
      { queryKey: ["characters"], exact: false },
    ]);
    // The list and the detail mean exactly those, so they cover nothing else.
    expect(invalidationsFor(7, ["campaigns", "campaign_players"])).toEqual([
      { queryKey: ["campaigns", 7], exact: true },
      // The campaign's row holds its shop, which the players' sheets follow.
      { queryKey: ["campaigns", 7, "shop"], exact: false },
      { queryKey: ["campaigns", 7, "player-view"], exact: false },
      { queryKey: ["campaigns"], exact: true },
      { queryKey: ["campaigns", 7, "players"], exact: false },
      { queryKey: ["campaigns", 7, "characters"], exact: false },
      { queryKey: ["sessions"], exact: false },
    ]);
  });

  it("refetches the players' view on a change to the campaign's row: its heading shows the name and the description", () => {
    // The detail ["campaigns", 7] is exact, so it does not cover the player view.
    expect(invalidationsFor(7, ["campaigns"])).toContainEqual({ queryKey: ["campaigns", 7, "player-view"], exact: false });
  });

  it("refetches the sessions on a change to the characters or the players: a session shows current names and holders", () => {
    expect(keysFor(7, ["characters"])).toContainEqual(["sessions"]);
    expect(keysFor(7, ["campaign_players"])).toContainEqual(["sessions"]);
  });

  it("refetches the shop's state on a change to the stash: the custom shop's stock, prices and ticks live there", () => {
    expect(keysFor(7, ["campaign_items"])).toContainEqual(["campaigns", 7, "shop"]);
    expect(invalidationsFor(7, ["campaign_items"])).toContainEqual({ queryKey: ["campaigns", 7, "shop"], exact: false });
  });

  it("after gone asks only what still answers: the list, the player view and what is outside the campaign", () => {
    expect(invalidationsFor(7, ["all"], true)).toEqual([
      { queryKey: ["campaigns"], exact: true },
      { queryKey: ["sessions"], exact: false },
      { queryKey: ["characters"], exact: false },
      { queryKey: ["campaigns", 7, "player-view"], exact: false },
    ]);
    // A change queued just before "gone": the campaign's own endpoints are left out.
    expect(invalidationsFor(7, ["campaigns", "characters"], true)).toEqual([
      { queryKey: ["campaigns"], exact: true },
      { queryKey: ["characters"], exact: false },
      { queryKey: ["sessions"], exact: false },
      { queryKey: ["campaigns", 7, "player-view"], exact: false },
    ]);
  });
});

// "ready" carries every table's version and each change its table's.
// A reconnect refetches only the tables whose version moved since the data
// was loaded, so pages that connect again after a restart ask for nothing.
describe("useCampaignLive catches up by version", () => {
  let root: Root;
  let qc: QueryClient;
  const last = () => FakeEventSource.all[FakeEventSource.all.length - 1];
  const V = { game_sessions: "gs1", characters: "ch1", campaign_players: "cp1", campaign_items: "ci1", campaign_bans: "cb1", campaigns: "c1", campaign_transfers: "ct1", campaign_shop_stock: "css1", campaign_shop_haggles: "csh1" };
  const ready = (versions: Record<string, string>): void => last().emit("ready", JSON.stringify({ v: versions }));
  /** A reconnect after a dropped connection, past the 30 s turn of the last catch-up. */
  const reconnect = async (versions: Record<string, string>): Promise<void> => {
    last().drop();
    await vi.advanceTimersByTimeAsync(31_000);
    ready(versions);
    await vi.advanceTimersByTimeAsync(300);
  };
  const invalidated = (spy: { mock: { calls: unknown[][] } }): unknown[] => spy.mock.calls.map(([filters]) => filters);
  let fetches: number;
  let fetchMs: number;

  beforeEach(() => {
    vi.useFakeTimers();
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    FakeEventSource.all = [];
    vi.stubGlobal("EventSource", FakeEventSource);
    qc = new QueryClient();
    fetches = 0;
    fetchMs = 10;
    root = createRoot(document.createElement("div"));
    act(() => root.render(createElement(QueryClientProvider, { client: qc }, createElement(Follower, { id: 7 }))));
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  /** A shown query of the campaign's characters, as the DM's party list has it. */
  async function showCharacters(): Promise<() => void> {
    const observer = new QueryObserver(qc, {
      queryKey: ["campaigns", 7, "characters"],
      queryFn: async () => {
        fetches += 1;
        await new Promise((r) => setTimeout(r, fetchMs));
        return [fetches];
      },
    });
    const unsubscribe = observer.subscribe(() => {});
    await vi.advanceTimersByTimeAsync(50);
    return unsubscribe;
  }

  it("refetches nothing on a reconnect when no version moved", async () => {
    ready(V);
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    await reconnect(V);
    await reconnect(V);
    expect(invalidate).not.toHaveBeenCalled();
  });

  it("after a hand-over refetches the list and the player view, not the campaign's own endpoints", async () => {
    ready(V);
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    // The campaign's DM changed, then the server says this user may no longer follow it.
    last().message({ t: "campaigns", v: "c2" });
    last().emit("gone");
    await vi.advanceTimersByTimeAsync(300);
    expect(invalidated(invalidate)).toEqual([
      { queryKey: ["campaigns"], exact: true },
      { queryKey: ["sessions"], exact: false },
      { queryKey: ["characters"], exact: false },
      { queryKey: ["campaigns", 7, "player-view"], exact: false },
    ]);
  });

  it("refetches only the tables whose version moved", async () => {
    ready(V);
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    await reconnect({ ...V, characters: "ch2" });
    expect(invalidated(invalidate)).toEqual(invalidationsFor(7, ["characters"]).map(({ queryKey, exact }) => ({ queryKey, exact })));
  });

  it("counts a change's version once its refetch is done, so the reconnect after it asks for nothing", async () => {
    const unsubscribe = await showCharacters();
    ready(V);
    last().message({ t: "characters", v: "ch2" });
    await vi.advanceTimersByTimeAsync(300);
    expect(fetches).toBe(2);

    const invalidate = vi.spyOn(qc, "invalidateQueries");
    await reconnect({ ...V, characters: "ch2" });
    expect(invalidate).not.toHaveBeenCalled();
    unsubscribe();
  });

  it("refetches a table once more when its change rode on a refetch already on its way", async () => {
    const unsubscribe = await showCharacters();
    ready(V);
    fetchMs = 1000;
    void qc.refetchQueries({ queryKey: ["campaigns", 7, "characters"] });
    last().message({ t: "characters", v: "ch2" });
    await vi.advanceTimersByTimeAsync(1100);
    // The refetch on its way, kept (it may have read before the change).
    expect(fetches).toBe(2);
    await vi.advanceTimersByTimeAsync(1500);
    // Then one more, started after the change, and no more after it.
    expect(fetches).toBe(3);
    await vi.advanceTimersByTimeAsync(5000);
    expect(fetches).toBe(3);

    // Its version is now known, so a reconnect asks for nothing.
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    await reconnect({ ...V, characters: "ch2" });
    expect(invalidate).not.toHaveBeenCalled();
    unsubscribe();
  });

  it("refetches a table on the reconnect when its change's refetch failed", async () => {
    let fail = false;
    const observer = new QueryObserver(qc, {
      queryKey: ["campaigns", 7, "characters"],
      queryFn: async () => {
        if (fail) throw new Error("502");
        return [1];
      },
      retry: false,
    });
    const unsubscribe = observer.subscribe(() => {});
    await vi.advanceTimersByTimeAsync(50);
    ready(V);
    fail = true;
    last().message({ t: "characters", v: "ch2" });
    await vi.advanceTimersByTimeAsync(300);

    fail = false;
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    await reconnect({ ...V, characters: "ch2" });
    expect(invalidate).toHaveBeenCalled();
    unsubscribe();
  });

  it("refetches a change without a version on the reconnect, and everything when the server sends no versions", async () => {
    ready(V);
    last().message({ t: "campaign_items" });
    await vi.advanceTimersByTimeAsync(300);
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    await reconnect(V);
    expect(invalidated(invalidate)).toEqual(invalidationsFor(7, ["campaign_items"]).map(({ queryKey, exact }) => ({ queryKey, exact })));

    invalidate.mockClear();
    last().drop();
    await vi.advanceTimersByTimeAsync(31_000);
    last().emit("ready");
    await vi.advanceTimersByTimeAsync(300);
    expect(invalidated(invalidate)).toEqual(invalidationsFor(7, ["all"]).map(({ queryKey, exact }) => ({ queryKey, exact })));
  });
});

// Leaving a campaign's pages closes its stream. Coming back while the cached
// queries are still fresh (staleTime, as in providers.tsx) refetches nothing
// on mount, so the new stream's first "ready" cannot be taken as the
// version of that data: what moved while nobody listened is refetched.
describe("useCampaignLive after leaving the campaign's pages and coming back", () => {
  const STALE_MS = 30_000;
  let root: Root;
  let qc: QueryClient;
  let fetches: number;
  let stopShowing: (() => void) | null;
  const last = () => FakeEventSource.all[FakeEventSource.all.length - 1];
  const V = { game_sessions: "gs1", characters: "ch1", campaign_players: "cp1", campaign_items: "ci1", campaign_bans: "cb1", campaigns: "c1", campaign_transfers: "ct1", campaign_shop_stock: "css1", campaign_shop_haggles: "csh1" };
  const ready = (versions: Record<string, string>): void => last().emit("ready", JSON.stringify({ v: versions }));

  /** The campaign page: it follows the campaign and shows its characters. */
  async function open(): Promise<void> {
    root = createRoot(document.createElement("div"));
    act(() => root.render(createElement(QueryClientProvider, { client: qc }, createElement(Follower, { id: 7 }))));
    const observer = new QueryObserver(qc, {
      queryKey: ["campaigns", 7, "characters"],
      queryFn: async () => {
        fetches += 1;
        return [fetches];
      },
    });
    stopShowing = observer.subscribe(() => {});
    await vi.advanceTimersByTimeAsync(50);
  }
  function leave(): void {
    act(() => root.unmount());
    stopShowing?.();
    stopShowing = null;
  }

  beforeEach(async () => {
    vi.useFakeTimers();
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    FakeEventSource.all = [];
    vi.stubGlobal("EventSource", FakeEventSource);
    qc = new QueryClient({ defaultOptions: { queries: { staleTime: STALE_MS } } });
    fetches = 0;
    await open();
    ready(V);
  });

  afterEach(() => {
    leave();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("refetches a table that changed while nobody listened, though the cache was still fresh", async () => {
    expect(fetches).toBe(1);
    leave();
    await vi.advanceTimersByTimeAsync(10_000);
    await open();
    // Fresh in the cache: nothing on mount.
    expect(fetches).toBe(1);
    ready({ ...V, characters: "ch2" });
    await vi.advanceTimersByTimeAsync(300);
    expect(fetches).toBe(2);
  });

  it("refetches nothing on coming back when no version moved", async () => {
    leave();
    await vi.advanceTimersByTimeAsync(10_000);
    await open();
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    ready(V);
    await vi.advanceTimersByTimeAsync(300);
    expect(invalidate).not.toHaveBeenCalled();
    expect(fetches).toBe(1);
  });

  it("takes the first ready as the data's again once the cache was stale, which the mount refetched", async () => {
    leave();
    await vi.advanceTimersByTimeAsync(STALE_MS + 10_000);
    await open();
    expect(fetches).toBe(2);
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    ready({ ...V, characters: "ch2" });
    await vi.advanceTimersByTimeAsync(300);
    expect(invalidate).not.toHaveBeenCalled();
  });

  it("does not drop a change still waiting in the burst's pause when the page closes", async () => {
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    last().message({ t: "characters", v: "ch2" });
    leave();
    await vi.advanceTimersByTimeAsync(300);
    expect(invalidate.mock.calls.map(([filters]) => filters)).toContainEqual({ queryKey: ["campaigns", 7, "characters"], exact: false });
  });

  /** The chat dock in the app shell: its summary stays shown while the pages change. */
  async function showDock(): Promise<{ fetches: () => number; stop: () => void }> {
    let dockFetches = 0;
    const stop = new QueryObserver(qc, {
      queryKey: ["campaigns", 7, "chat", "summary"],
      queryFn: async ({ queryKey }) => {
        markChatFetch(qc, queryKey);
        dockFetches += 1;
        return {};
      },
    }).subscribe(() => {});
    await vi.advanceTimersByTimeAsync(50);
    return { fetches: () => dockFetches, stop };
  }
  const chatInvalidations = (spy: { mock: { calls: unknown[][] } }): unknown[] =>
    spy.mock.calls.map(([filters]) => filters).filter((f) => JSON.stringify(f).includes('"chat"'));

  it("does not refetch the shown chat on a page change within the campaign (the campaign page to a sheet)", async () => {
    const dock = await showDock();
    expect(dock.fetches()).toBe(1);
    leave();
    await vi.advanceTimersByTimeAsync(500);
    await open();
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    ready(V);
    // Past the chat's burst pause (CHAT_DEBOUNCE_MS).
    await vi.advanceTimersByTimeAsync(1_000);
    expect(chatInvalidations(invalidate)).toEqual([]);
    expect(dock.fetches()).toBe(1);
    dock.stop();
  });

  it("refetches the shown chat when coming back after a while, when a message may have come meanwhile", async () => {
    const dock = await showDock();
    leave();
    await vi.advanceTimersByTimeAsync(10_000);
    await open();
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    ready(V);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(chatInvalidations(invalidate)).toEqual([{ queryKey: ["campaigns", 7, "chat", "summary"], exact: true }]);
    expect(dock.fetches()).toBe(2);
    dock.stop();
  });
});

describe("useCampaignLive and the chat", () => {
  let root: Root;
  let qc: QueryClient;
  const last = () => FakeEventSource.all[FakeEventSource.all.length - 1];
  const chatCalls = (spy: { mock: { calls: unknown[][] } }): unknown[] =>
    spy.mock.calls.map(([filters]) => filters).filter((f) => JSON.stringify(f).includes('"chat"'));

  beforeEach(() => {
    vi.useFakeTimers();
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    FakeEventSource.all = [];
    vi.stubGlobal("EventSource", FakeEventSource);
    qc = new QueryClient();
    root = createRoot(document.createElement("div"));
    act(() => root.render(createElement(QueryClientProvider, { client: qc }, createElement(Follower, { id: 7 }))));
    last().emit("ready");
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  /**
   * The chat as the dock shows it (the summary), or with a conversation open:
   * active queries under the campaign's chat key, whose fetches note when they
   * start as useChat's do. A fetch takes `fetchMs` to come back.
   */
  let fetchMs = 0;
  async function showChat(...keys: string[][]): Promise<() => void> {
    const all = keys.length > 0 ? keys : [["summary"]];
    const stops = all.map((k) =>
      new QueryObserver(qc, {
        queryKey: ["campaigns", 7, "chat", ...k],
        queryFn: async ({ queryKey }) => {
          markChatFetch(qc, queryKey);
          await new Promise((resolve) => setTimeout(resolve, fetchMs));
          return {};
        },
      }).subscribe(() => {}),
    );
    await vi.advanceTimersByTimeAsync(50);
    return () => stops.forEach((stop) => stop());
  }
  beforeEach(() => {
    fetchMs = 0;
  });
  const SUMMARY = { queryKey: ["campaigns", 7, "chat", "summary"], exact: true };
  const BURST_MS = 700;

  it("refetches the summary once for a burst of chat events, and nothing of the tables", async () => {
    const stop = await showChat();
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    last().emit("chat", '{"k":3}');
    last().emit("chat", '{"k":4}');
    await vi.advanceTimersByTimeAsync(BURST_MS);
    expect(invalidate.mock.calls.map(([filters]) => filters)).toEqual([SUMMARY]);
    stop();
  });

  it("refetches only the open conversation, whose newest page brings the summary", async () => {
    const stop = await showChat(["summary"], ["thread", "group"]);
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    last().emit("chat", '{"k":3}');
    await vi.advanceTimersByTimeAsync(BURST_MS);
    expect(invalidate.mock.calls.map(([filters]) => filters)).toEqual([{ queryKey: ["campaigns", 7, "chat", "thread", "group"], exact: true }]);
    stop();
  });

  it("leaves a query fetched anew after the burst's last signal (the sender's own refetch)", async () => {
    const stop = await showChat();
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    last().emit("chat", '{"k":3}');
    await vi.advanceTimersByTimeAsync(100);
    void qc.refetchQueries({ queryKey: ["campaigns", 7, "chat", "summary"] });
    await vi.advanceTimersByTimeAsync(BURST_MS);
    expect(invalidate).not.toHaveBeenCalled();
    stop();
  });

  it("refetches a query whose fetch was on its way when the signal came, though it came back after", async () => {
    fetchMs = 300;
    const stop = await showChat();
    await vi.advanceTimersByTimeAsync(fetchMs);
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    // A fetch starts (the poll, or the reader's own read), the message is
    // written and signalled while it is on its way, and it comes back after.
    void qc.refetchQueries({ queryKey: ["campaigns", 7, "chat", "summary"] });
    await vi.advanceTimersByTimeAsync(100);
    last().emit("chat", '{"k":3}');
    await vi.advanceTimersByTimeAsync(250);
    expect(qc.getQueryState(["campaigns", 7, "chat", "summary"])?.fetchStatus).toBe("idle");
    await vi.advanceTimersByTimeAsync(BURST_MS);
    expect(invalidate.mock.calls.map(([filters]) => filters)).toEqual([SUMMARY]);
    stop();
  });

  it("asks nothing when the chat is not shown", async () => {
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    last().emit("chat", '{"k":3}');
    await vi.advanceTimersByTimeAsync(BURST_MS);
    expect(invalidate).not.toHaveBeenCalled();
  });

  it("refetches the chat when someone joins or leaves, and not for other tables", async () => {
    const stop = await showChat();
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    last().message({ t: "characters", v: "ch2" });
    await vi.advanceTimersByTimeAsync(BURST_MS);
    expect(chatCalls(invalidate)).toEqual([]);
    last().message({ t: "campaign_players", v: "cp2" });
    await vi.advanceTimersByTimeAsync(BURST_MS);
    expect(chatCalls(invalidate)).toEqual([SUMMARY]);
    stop();
  });

  it("refetches the summary beside an open conversation when the campaign's row changes (the DM may have paused the chat)", async () => {
    const stop = await showChat(["summary"], ["thread", "group"]);
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    last().message({ t: "campaigns", v: "c2" });
    await vi.advanceTimersByTimeAsync(BURST_MS);
    expect(chatCalls(invalidate)).toEqual([SUMMARY, { queryKey: ["campaigns", 7, "chat", "thread", "group"], exact: true }]);
    stop();
  });

  it("refetches the chat after a reconnect, when a message may have come meanwhile", async () => {
    const stop = await showChat();
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    last().drop();
    last().emit("ready");
    await vi.advanceTimersByTimeAsync(BURST_MS);
    expect(chatCalls(invalidate)).toEqual([SUMMARY]);
    stop();
  });
});
