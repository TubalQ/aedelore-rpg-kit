// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider, type Query } from "@tanstack/react-query";
import { LIVE_SAFETY_POLL_MS, setLive } from "./live-streams";
import { useCampaignCharacters, useCampaignPlayers, usePlayerCampaignView } from "./useCampaigns";
import { useCharacter } from "./useCharacters";
import { useSession } from "./useSessions";

// The hooks that show a campaign take their poll from livePollMs: their own
// interval while the campaign's stream is down, the safety net while it is
// healthy. A hook back on a fixed number would poll at full rate under a
// healthy stream (or, the other way, stay slow when it drops).

function Follower() {
  useCampaignPlayers(7);
  useCampaignCharacters(7);
  usePlayerCampaignView(7);
  useCharacter(3);
  useSession(5);
  return null;
}

let root: Root;
let qc: QueryClient;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  // The sheet and the session carry their campaign; the lists need no body.
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const body = /\/api\/(characters|sessions)\/\d+$/.test(url) ? { id: 1, campaignId: 7 } : [];
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }),
  );
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  root = createRoot(document.createElement("div"));
});

afterEach(() => {
  act(() => root.unmount());
  setLive(7, false);
  vi.unstubAllGlobals();
});

/** Each shown query's poll interval as its hook computes it now. */
function intervals(): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const query of qc.getQueryCache().getAll() as Query[]) {
    const interval = query.observers[0]?.options.refetchInterval;
    out[JSON.stringify(query.queryKey)] = typeof interval === "function" ? interval(query) : interval;
  }
  return out;
}

describe("the campaign hooks' polls follow the live stream", () => {
  it("poll at their own rate while the stream is down and at the safety net while it is healthy", async () => {
    await act(async () => root.render(<QueryClientProvider client={qc}><Follower /></QueryClientProvider>));
    await act(async () => new Promise((r) => setTimeout(r, 0)));
    const down = intervals();
    expect(Object.keys(down)).toHaveLength(5);
    for (const value of Object.values(down)) expect(value).not.toBe(LIVE_SAFETY_POLL_MS);

    act(() => setLive(7, true));
    for (const value of Object.values(intervals())) expect(value).toBe(LIVE_SAFETY_POLL_MS);
  });
});
