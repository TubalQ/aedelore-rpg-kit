// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { PlayerSessionEntry } from "@/lib/db/queries/campaigns";
import { useLocaleStore } from "@/stores/locale-store";
import { PlayerSessionCard } from "./player-session-card";

// The player's list has a locked session without its content. The
// closed card shows its icons from the list, and the content is read when the
// card is opened, once; the newest active session comes with its content.

const CAMPAIGN = 4;
const story = { hook: "", prolog: "", sessionNotes: { summary: "They crossed the river", followUp: "" }, readAloud: [], npcs: [], places: [], encounters: [], items: [], equipment: [], eventLog: [], turningPoints: [] };

function entry(over: Partial<PlayerSessionEntry>): PlayerSessionEntry {
  return {
    id: 21,
    sessionNumber: 1,
    title: "Crossing",
    date: null,
    status: "locked",
    state: "locked",
    data: null,
    shows: { readAloud: true, places: false, npcs: true, rewards: false },
    received: { items: [], equipment: [] },
    ...over,
  };
}

let answer: { status: number; body: unknown };
let asked: string[];
let root: Root;
let container: HTMLDivElement;
let qc: QueryClient;

async function waitFor(check: () => boolean, ms = 3000): Promise<void> {
  const until = Date.now() + ms;
  while (!check()) {
    if (Date.now() > until) throw new Error("waitFor timed out");
    await act(() => new Promise((r) => setTimeout(r, 10)));
  }
}

async function show(session: PlayerSessionEntry): Promise<void> {
  await act(async () =>
    root.render(
      <QueryClientProvider client={qc}>
        <PlayerSessionCard campaignId={CAMPAIGN} session={session} />
      </QueryClientProvider>,
    ),
  );
}

const toggle = (): Promise<void> => act(async () => container.querySelector("button")!.click());
const icons = (): (string | null)[] => [...container.querySelectorAll("button [aria-label]")].map((el) => el.getAttribute("aria-label"));

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useLocaleStore.setState({ locale: "en" });
  answer = { status: 200, body: { id: 21, sessionNumber: 1, title: "Crossing", date: null, status: "locked", data: story } };
  asked = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      asked.push(String(input));
      return new Response(JSON.stringify(answer.body), { status: answer.status, headers: { "content-type": "application/json" } });
    }),
  );
  // The app's staleTime (providers.tsx), so that reopening a card shows what it read.
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  qc.clear();
  vi.unstubAllGlobals();
});

describe("PlayerSessionCard", () => {
  it("shows a locked session's icons from the list and reads its content when opened, once", async () => {
    await show(entry({}));
    expect(icons()).toEqual(["Read Aloud", "NPCs"]);
    expect(asked).toEqual([]);

    await toggle();
    await waitFor(() => container.textContent?.includes("They crossed the river") ?? false);
    expect(asked).toEqual([`/api/campaigns/${CAMPAIGN}/player-view/sessions/21`]);

    // Closed and opened again: the content is there, and not read again.
    await toggle();
    await toggle();
    expect(container.textContent).toContain("They crossed the river");
    expect(asked).toHaveLength(1);
  });

  it("reads an open locked session again after the player view has been read again", async () => {
    await show(entry({}));
    await toggle();
    await waitFor(() => container.textContent?.includes("They crossed the river") ?? false);
    expect(asked).toHaveLength(1);
    // The player view is read again (a live update or the poll): the open card follows it.
    answer = { status: 200, body: { id: 21, sessionNumber: 1, title: "Crossing", date: null, status: "locked", data: { ...story, sessionNotes: { summary: "They crossed the sea", followUp: "" } } } };
    await act(async () => {
      qc.setQueryData(["campaigns", CAMPAIGN, "player-view"], { campaign: null, party: [], myCharacter: null, sessions: [] });
    });
    await waitFor(() => asked.length === 2);
    expect(asked[1]).toBe(`/api/campaigns/${CAMPAIGN}/player-view/sessions/21`);
  });

  it("opens the newest active session with the content it came with, without a request", async () => {
    await show(entry({ status: "active", state: "started", data: story }));
    await toggle();
    expect(container.textContent).toContain("They crossed the river");
    expect(asked).toEqual([]);
  });

  it("says so in the player's language when the DM no longer shows the session", async () => {
    useLocaleStore.setState({ locale: "sv" });
    answer = { status: 404, body: { error: "The DM does not show that session to the players right now.", code: "sessionNotShown" } };
    await show(entry({}));
    await toggle();
    await waitFor(() => container.textContent?.includes("DM:n visar inte den sessionen") ?? false);
  });
});
