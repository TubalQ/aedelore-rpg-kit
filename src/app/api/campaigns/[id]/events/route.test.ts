import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { CampaignVersions, ChangeTable } from "@/lib/realtime/tables";

// The live stream with its caps and its end when the app stops, and the hub
// behind it: the real hub,
// with the LISTEN connection replaced by a function that delivers a NOTIFY
// payload, and the database reads replaced by fakes that count their calls.

let currentUser = "u-1";
vi.mock("@/lib/auth/api-auth", () => ({
  apiAuth: vi.fn(async () => ({ user: { id: currentUser } })),
  sessionAuth: vi.fn(),
}));

let notify: (payload: string) => void = () => {
  throw new Error("not listening yet");
};
// The chat's own channel, on the same LISTEN connection.
let notifyChat: (payload: string) => void = () => {
  throw new Error("not listening yet");
};
vi.mock("postgres", () => ({
  default: () => ({
    listen: async (channel: string, fn: (payload: string) => void) => {
      if (channel === "aedelore_chat") notifyChat = fn;
      else notify = fn;
    },
  }),
}));
process.env.DATABASE_URL ??= "postgres://live-test";

const VERSIONS: CampaignVersions = {
  game_sessions: "gs-1", characters: "ch-1", campaign_players: "cp-1", campaign_items: "ci-1", campaign_bans: "cb-1", campaigns: "c-1", campaign_transfers: "ct-1", campaign_shop_stock: "css-1", campaign_shop_haggles: "csh-1",
};
/** Who may follow which campaign. */
let members: Record<number, string[]> = {};
const mayFollow = (campaignId: number, userId: string): boolean => (members[campaignId] ?? []).includes(userId);
const canFollow = vi.fn(async (campaignId: number, userId: string) => mayFollow(campaignId, userId));
const readState = vi.fn(async (campaignId: number, userId: string) => ({ versions: VERSIONS, follows: mayFollow(campaignId, userId) }));
const readChange = vi.fn(async (campaignId: number, table: ChangeTable, userIds: readonly string[] | null) => ({
  version: `${table}@${readChange.mock.calls.length}`,
  followers: userIds ? new Set(userIds.filter((u) => mayFollow(campaignId, u))) : null,
}));
vi.mock("@/lib/db/queries/campaign-live", () => ({
  canFollowCampaign: (c: number, u: string) => canFollow(c, u),
  readCampaignLiveState: (c: number, u: string) => readState(c, u),
  readCampaignChange: (c: number, t: ChangeTable, u: readonly string[] | null) => readChange(c, t, u),
}));

const { GET, STREAM_LIFETIME_MS } = await import("./route");
const { beginShutdown } = await import("@/lib/realtime/shutdown");

interface Opened {
  res: Response;
  abort: () => void;
  /** What the stream has sent once `text` is in it, or once it ended. */
  readUntil: (text: string) => Promise<{ got: string; done: boolean }>;
  /** What it has sent so far, without waiting. */
  sent: () => string;
}

const decoder = new TextDecoder();
const open: Opened[] = [];

async function follow(user = "u-1", campaignId = 7): Promise<Opened> {
  currentUser = user;
  const controller = new AbortController();
  const req = new NextRequest(`http://localhost/api/campaigns/${campaignId}/events`, { signal: controller.signal });
  const res = await GET(req, { params: Promise.resolve({ id: String(campaignId) }) });
  const reader = res.status === 200 ? res.body?.getReader() : undefined;
  let got = "";
  let pending: Promise<ReadableStreamReadResult<Uint8Array>> | null = null;
  const opened: Opened = {
    res,
    abort: () => controller.abort(),
    readUntil: async (text) => {
      if (!reader) throw new Error(`no stream: ${res.status}`);
      for (;;) {
        if (got.includes(text)) return { got, done: false };
        pending ??= reader.read();
        const chunk = await pending;
        pending = null;
        if (chunk.done) return { got, done: true };
        got += decoder.decode(chunk.value);
      }
    },
    sent: () => got,
  };
  if (res.status === 200) open.push(opened);
  return opened;
}

/** Lets the hub's reads and the streams' writes run. */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
};
const change = (t: ChangeTable, c = 7): void => notify(JSON.stringify({ t, c }));
const subscribers = (campaignId: number): number =>
  (globalThis as { __aedeloreChanges?: { listeners: Map<number, Set<unknown>> } }).__aedeloreChanges?.listeners.get(campaignId)?.size ?? 0;

beforeEach(() => {
  members = { 7: ["u-1", "u-2", "dm"], 8: ["u-3"] };
  canFollow.mockClear();
  readState.mockClear();
  readChange.mockClear();
});

afterEach(async () => {
  for (const o of open.splice(0)) o.abort();
  await settle();
});

describe("GET /api/campaigns/[id]/events", () => {
  it("opens with 'ready' carrying every table's version, and a second write", async () => {
    const live = await follow();
    expect(live.res.headers.get("Content-Type")).toBe("text/event-stream; charset=utf-8");
    expect((await live.readUntil(": ok\n\n")).got).toBe(`retry: 5000\nevent: ready\ndata: ${JSON.stringify({ v: VERSIONS })}\n\n: ok\n\n`);
  });

  it("answers 404 to someone outside the campaign", async () => {
    expect((await follow("u-3", 7)).res.status).toBe(404);
  });

  it("refuses the 21st stream of an account with a code, and takes one again when a stream closes", async () => {
    const mine = [];
    for (let i = 0; i < 20; i++) mine.push(await follow("u-1"));
    expect(mine.map((o) => o.res.status)).toEqual(Array(20).fill(200));

    const refused = await follow("u-1");
    expect(refused.res.status).toBe(429);
    expect(await refused.res.json()).toMatchObject({ code: "tooManyLiveStreams", params: { max: 20 } });
    // Another account is not affected.
    expect((await follow("u-2")).res.status).toBe(200);

    mine[0].abort();
    await settle();
    expect((await follow("u-1")).res.status).toBe(200);
  });

  it("reads a change once for the campaign, however many streams and accounts follow it, and tells only that campaign", async () => {
    const tabs = [await follow("u-1"), await follow("u-1"), await follow("u-1"), await follow("u-2"), await follow("dm")];
    const elsewhere = await follow("u-3", 8);
    for (const tab of [...tabs, elsewhere]) await tab.readUntil(": ok");

    change("characters");
    for (const tab of tabs) expect((await tab.readUntil('data: {"t":"characters","v":"characters@1"}')).done).toBe(false);
    expect(readChange.mock.calls).toEqual([[7, "characters", null]]);

    // A change to who is in it: the users are asked about together, in the same one read.
    change("campaign_players");
    for (const tab of tabs) expect((await tab.readUntil('data: {"t":"campaign_players"')).done).toBe(false);
    expect(readChange).toHaveBeenCalledTimes(2);
    const [campaignId, table, users] = readChange.mock.calls[1];
    expect([campaignId, table, [...new Set(users)].sort()]).toEqual([7, "campaign_players", ["dm", "u-1", "u-2"]]);

    await settle();
    expect(elsewhere.sent()).not.toContain('data: {"t"');
    expect(readState).toHaveBeenCalledTimes(tabs.length + 1);
  });

  it("tells a removed player 'gone', ends that stream only, and gives its place back", async () => {
    const kept = await follow("u-1");
    const removed = [await follow("u-2"), await follow("u-2")];
    for (const tab of [kept, ...removed]) await tab.readUntil(": ok");
    expect(subscribers(7)).toBe(3);

    members[7] = ["u-1", "dm"];
    change("campaign_players");
    for (const tab of removed) {
      const end = await tab.readUntil("never");
      expect(end.done).toBe(true);
      expect(end.got).toContain("event: gone\ndata: {}\n\n");
      expect(end.got).not.toContain("data: {\"t\"");
    }
    expect(subscribers(7)).toBe(1);
    expect((await kept.readUntil('data: {"t":"campaign_players"')).done).toBe(false);
    expect(readChange).toHaveBeenCalledTimes(1);
  });

  it("ends the streams, without 'gone', when the membership check fails, and sends a change without its version when only that fails", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const a = await follow("u-1");
    const b = await follow("u-2");
    await a.readUntil(": ok");
    await b.readUntil(": ok");

    readChange.mockRejectedValueOnce(new Error("database down"));
    change("game_sessions");
    expect((await a.readUntil('data: {"t":"game_sessions","v":null}')).done).toBe(false);
    expect((await b.readUntil('data: {"t":"game_sessions","v":null}')).done).toBe(false);

    readChange.mockRejectedValueOnce(new Error("database down"));
    change("campaigns");
    for (const live of [a, b]) {
      const end = await live.readUntil("never");
      expect(end.done).toBe(true);
      expect(end.got).not.toContain("gone");
    }
    // Logged once for the campaign, not once per stream.
    expect(error).toHaveBeenCalledTimes(2);
    error.mockRestore();
  });

  it("tells a stream 'gone' when the user was removed between the check and the subscription", async () => {
    readState.mockResolvedValueOnce({ versions: VERSIONS, follows: false });
    const live = await follow("u-1");
    expect(live.res.status).toBe(200);
    const end = await live.readUntil("never");
    expect(end).toEqual({ got: "event: gone\ndata: {}\n\n", done: true });
  });

  it("sends a change that comes before 'ready' after it", async () => {
    let answer: (state: { versions: CampaignVersions; follows: boolean }) => void = () => {};
    readState.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const live = await follow("u-1");
    await settle();
    change("characters");
    await settle();
    expect(live.sent()).toBe("");
    answer({ versions: VERSIONS, follows: true });
    const { got } = await live.readUntil('"t":"characters"');
    expect(got.indexOf("event: ready")).toBeGreaterThanOrEqual(0);
    expect(got.indexOf("event: ready")).toBeLessThan(got.indexOf('"t":"characters"'));
  });

  it("reads changes that come during a read once more, after it, so their version is read after them", async () => {
    const live = await follow("u-1");
    await live.readUntil(": ok");
    let finish: () => void = () => {};
    readChange.mockImplementationOnce(
      (_c: number, table: ChangeTable) =>
        new Promise((resolve) => (finish = () => resolve({ version: `${table}@slow`, followers: null }))),
    );
    change("game_sessions");
    await settle();
    change("game_sessions");
    change("game_sessions");
    await settle();
    expect(readChange).toHaveBeenCalledTimes(1);
    finish();
    const { got } = await live.readUntil('"v":"game_sessions@2"');
    expect(got).toContain('"v":"game_sessions@slow"');
    await settle();
    expect(readChange).toHaveBeenCalledTimes(2);
  });

  it("passes a direct conversation's chat signal only to its two people, the group's to every member, with only its id", async () => {
    const u1 = await follow("u-1");
    const u2 = await follow("u-2");
    const dm = await follow("dm");
    const elsewhere = await follow("u-3", 8);
    for (const tab of [u1, u2, dm, elsewhere]) await tab.readUntil(": ok");

    notifyChat(JSON.stringify({ c: 7, k: 41, u: ["u-1", "u-2"] }));
    for (const tab of [u1, u2]) expect((await tab.readUntil('event: chat\ndata: {"k":41}\n\n')).done).toBe(false);
    await settle();
    // The DM follows the campaign but is not in the players' conversation.
    expect(dm.sent()).not.toContain("event: chat");

    notifyChat(JSON.stringify({ c: 7, k: 40, u: null }));
    for (const tab of [u1, u2, dm]) expect((await tab.readUntil('event: chat\ndata: {"k":40}\n\n')).done).toBe(false);
    await settle();
    expect(elsewhere.sent()).not.toContain("event: chat");
    // A chat signal reads nothing, and is no table change.
    expect(readChange).not.toHaveBeenCalled();
    for (const tab of [u1, u2, dm]) expect(tab.sent()).not.toContain('data: {"t"');
  });

  it("reads only the chat's own payloads", async () => {
    const { parseChatSignal } = await import("@/lib/realtime/changes");
    expect(parseChatSignal('{"c":7,"k":3,"u":null}')).toEqual({ c: 7, k: 3, u: null });
    expect(parseChatSignal('{"c":7,"k":3,"u":["a","b"]}')).toEqual({ c: 7, k: 3, u: ["a", "b"] });
    expect(parseChatSignal('{"c":7,"k":3,"u":["a"]}')).toBeNull();
    expect(parseChatSignal('{"c":7,"k":3}')).toBeNull();
    expect(parseChatSignal('{"c":"7","k":3,"u":null}')).toBeNull();
    expect(parseChatSignal('{"t":"characters","c":7}')).toBeNull();
    expect(parseChatSignal("not json")).toBeNull();
  });

  // Last: the stop cannot be undone in this process.
  it("ends a stream cleanly after its lifetime, before a proxy's 600 s cuts it, with a quick reconnect", async () => {
    vi.useFakeTimers();
    try {
      const a = await follow("u-1");
      await vi.advanceTimersByTimeAsync(10);
      await a.readUntil(": ok");
      await vi.advanceTimersByTimeAsync(STREAM_LIFETIME_MS.min - 1000);
      expect(subscribers(7)).toBe(1);
      expect(a.sent()).not.toContain("retry: 1000");
      await vi.advanceTimersByTimeAsync(STREAM_LIFETIME_MS.spread + 1000);
      const end = await a.readUntil("never");
      expect(end.done).toBe(true);
      expect(end.got.endsWith("retry: 1000\n\n")).toBe(true);
      expect(subscribers(7)).toBe(0);
      expect(STREAM_LIFETIME_MS.min + STREAM_LIFETIME_MS.spread).toBeLessThan(600_000);
    } finally {
      vi.useRealTimers();
    }
  });

  it("ends every stream when the app stops, with a spread-out reconnect, and refuses new ones", async () => {
    const a = await follow("u-1");
    const b = await follow("u-2");
    await a.readUntil(": ok");
    await b.readUntil(": ok");

    beginShutdown();
    for (const live of [a, b]) {
      const end = await live.readUntil("never");
      expect(end.done).toBe(true);
      const retry = Number(/retry: (\d+)\n\n$/.exec(end.got)?.[1]);
      expect(retry).toBeGreaterThanOrEqual(5000);
      expect(retry).toBeLessThan(15_000);
    }
    expect(subscribers(7)).toBe(0);

    const refused = await follow("u-3", 8);
    expect(refused.res.status).toBe(503);
    expect(await refused.res.json()).toMatchObject({ code: "liveUpdatesBusy" });
  });
});
