// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionDataSchema, newEncounter, newNpc, type SessionData } from "@/lib/schemas/session";

// The real SessionEditor, autosave and React Query hooks against an in-memory
// server. Only the heavy child views are stubbed: the stub lists the npcs and
// the event log and has buttons that edit them the way the real views do
// (a whole-list patch through onDataChange).
//
// Regression guard for changes made elsewhere while the editor is open (the
// MCP during play): they must reach the editor, and the editor's next save of
// the same list must not write them away.

type DataChange = (patch: Partial<SessionData>, immediate?: boolean) => void;

const { push, party, owned } = vi.hoisted(() => ({
  push: vi.fn(),
  party: [{ id: 1, name: "Aria" }],
  // The campaign read on its own when it is not in the user's list: a ready campaign.
  owned: { campaign: undefined as { id: number; name: string; catalogStatus: string | null } | undefined },
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/hooks/useCampaigns", () => ({
  useCampaign: (id: number) => ({ data: id > 0 ? owned.campaign : undefined }),
  useCampaignCharacters: () => ({ data: party }),
  useCampaigns: () => ({ data: [] }),
  useDmCharacterControl: () => ({ mutate: vi.fn() }),
}));
vi.mock("./play/play-view", () => ({ PlayView: () => null }));
vi.mock("./plan/session-panel", () => ({ SessionPanel: () => null }));
vi.mock("./plan/plan-view", async () => {
  // The real visibility picker on the first npc, as its card has it.
  const { VisibilityPicker } = await import("./cards/visibility-picker");
  return {
    PlanView: ({ data, onDataChange }: { data: SessionData; onDataChange: DataChange }) => (
      <div>
        <ul data-testid="npcs">{data.npcs.map((n, i) => <li key={i}>{n.name}</li>)}</ul>
        <ul data-testid="events">{data.eventLog.map((e, i) => <li key={i}>{e.text}</li>)}</ul>
        <button
          data-testid="rename-first-npc"
          onClick={() => onDataChange({ npcs: data.npcs.map((n, i) => (i === 0 ? { ...n, name: `${n.name}!` } : n)) })}
        />
        <VisibilityPicker value={data.npcs[0]} disabled={false}
          onChange={(v) => onDataChange({ npcs: data.npcs.map((n, i) => (i === 0 ? { ...n, ...v } : n)) })} />
      </div>
    ),
  };
});

const { SessionEditor } = await import("./session-editor");

// ---------------------------------------------------------------------------
// In-memory server: GET returns the row, PUT merges data per top-level key
// (what updateSession does with `data || patch`).
// ---------------------------------------------------------------------------

let row: { id: number; campaignId: number; sessionNumber: number; title: string; date: null; location: null; gameLocation: null; status: string; started: boolean; data: SessionData };
const puts: Record<string, unknown>[] = [];
const starts: string[] = [];

function serverWrite(patch: Partial<SessionData>): void {
  row = { ...row, data: SessionDataSchema.parse({ ...row.data, ...patch }) };
}

async function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = String(input);
  if (url === "/api/sessions/1" && (!init?.method || init.method === "GET")) {
    return new Response(JSON.stringify(row), { status: 200 });
  }
  if (url === "/api/sessions/1" && init?.method === "PUT") {
    const body = JSON.parse(String(init.body)) as { data?: Partial<SessionData> };
    puts.push(body);
    if (body.data) serverWrite(body.data);
    return new Response(JSON.stringify(row), { status: 200 });
  }
  if (url === "/api/sessions/1/start" && init?.method === "POST") {
    starts.push(url);
    row = { ...row, started: true };
    return new Response(JSON.stringify({ success: true }), { status: 200 });
  }
  if (url === "/api/sessions/1/lock" && init?.method === "POST") {
    row = { ...row, status: "locked", started: true };
    return new Response(JSON.stringify({ success: true }), { status: 200 });
  }
  return new Response(JSON.stringify({ error: `unexpected ${init?.method ?? "GET"} ${url}` }), { status: 500 });
}

// The editor takes server data into its local copy in a render of its own
// after the refetch, so assertions on the DOM wait for it.

// ---------------------------------------------------------------------------

let container: HTMLDivElement;
let root: Root;
let queryClient: QueryClient;

const texts = (testId: string): string[] =>
  Array.from(container.querySelectorAll(`[data-testid="${testId}"] li`)).map((li) => li.textContent ?? "");

async function waitFor(check: () => boolean, ms = 4000): Promise<void> {
  const until = Date.now() + ms;
  while (!check()) {
    if (Date.now() > until) throw new Error("waitFor timed out");
    await act(() => new Promise((r) => setTimeout(r, 25)));
  }
}

/** What the 10 s poll does, without waiting 10 s. */
const poll = (): Promise<void> => act(() => queryClient.refetchQueries({ queryKey: ["sessions", 1] }));

const click = (testId: string): Promise<void> =>
  act(async () => {
    container.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`)!.click();
  });

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("fetch", vi.fn(fakeFetch));
  puts.length = 0;
  starts.length = 0;
  row = {
    id: 1, campaignId: 9, sessionNumber: 1, title: "Test", date: null, location: null, gameLocation: null, status: "active", started: true,
    data: SessionDataSchema.parse({ npcs: [newNpc({ name: "Arvid", visibleTo: "all" })] }),
  };
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      <QueryClientProvider client={queryClient}>
        <SessionEditor sessionId={1} />
      </QueryClientProvider>,
    );
  });
  await waitFor(() => texts("npcs").length > 0);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  queryClient.clear();
  vi.unstubAllGlobals();
});

describe("SessionEditor with changes made elsewhere", () => {
  it("polls the session while it is open", () => {
    // Every 10 s while no healthy campaign stream carries the changes (livePollMs).
    const query = queryClient.getQueryCache().find({ queryKey: ["sessions", 1] });
    const interval = query?.observers[0]?.options.refetchInterval;
    expect(typeof interval === "function" && query ? interval(query) : interval).toBe(10_000);
  });

  it("shows an npc the MCP added, and keeps it when the user then edits the npc list", async () => {
    serverWrite({ npcs: [...row.data.npcs, newNpc({ name: "Sigrun" })] });
    await poll();
    await waitFor(() => texts("npcs").length === 2);
    expect(texts("npcs")).toEqual(["Arvid", "Sigrun"]);

    await click("rename-first-npc");
    await waitFor(() => puts.length > 0);

    expect(row.data.npcs.map((n) => n.name)).toEqual(["Arvid!", "Sigrun"]);
  });

  it("keeps an unsaved npc edit through a poll and still takes the event the MCP logged", async () => {
    await click("rename-first-npc"); // queued, not yet saved (1.5 s debounce)
    serverWrite({ eventLog: SessionDataSchema.parse({ eventLog: [{ text: "Logged by the MCP" }] }).eventLog });
    await poll();
    await waitFor(() => texts("events").length === 1);

    expect(texts("npcs")).toEqual(["Arvid!"]);
    expect(texts("events")).toEqual(["Logged by the MCP"]);

    await waitFor(() => puts.length > 0);
    // Only the changed list is sent, with the list as it was before the edit.
    expect(puts[0]).toEqual({ data: { npcs: expect.any(Array) }, base: { npcs: expect.any(Array) } });
    expect((puts[0] as { base: { npcs: { name: string }[] } }).base.npcs.map((n) => n.name)).not.toContain("Arvid!");
    expect(row.data.npcs.map((n) => n.name)).toEqual(["Arvid!"]);
    expect(row.data.eventLog.map((e) => e.text)).toEqual(["Logged by the MCP"]);
  });
});

// The editor gives the cards the campaign's characters, and a card shared
// with one of them is saved like any edit: names, ids and the list it was based on.
describe("SessionEditor visibility per character", () => {
  const pick = (text: string): Promise<void> =>
    act(async () => {
      Array.from(container.querySelectorAll<HTMLElement>("[role=dialog] button, [role=dialog] label"))
        .find((el) => el.textContent === text)!
        .click();
    });

  it("saves an npc shared with a chosen character as its name and id, merged against what it was", async () => {
    await act(async () => container.querySelector<HTMLButtonElement>("button[aria-haspopup=dialog]")!.click());
    await pick("Chosen characters");
    await pick("Aria");
    await waitFor(() => puts.length > 0);

    const put = puts[puts.length - 1] as { data: { npcs: SessionData["npcs"] }; base: { npcs: SessionData["npcs"] } };
    expect(put.data.npcs[0]).toMatchObject({ name: "Arvid", visibleTo: ["Aria"], visibleToRefs: [{ id: 1, name: "Aria" }] });
    expect(put.base.npcs[0]).toMatchObject({ visibleTo: "all", visibleToRefs: [] });
    expect(row.data.npcs[0]).toMatchObject({ visibleTo: ["Aria"], visibleToRefs: [{ id: 1, name: "Aria" }] });
  });
});

// Locking keeps the DM on the session, shown locked.
describe("SessionEditor lock", () => {
  it("stays on the session after locking and shows it locked", async () => {
    push.mockClear();
    vi.stubGlobal("confirm", () => true);
    const lockButton = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Lock session")!;
    await act(async () => lockButton.click());
    await waitFor(() => (container.textContent ?? "").includes("Locked"));
    expect(push).not.toHaveBeenCalled();
    expect(Array.from(container.querySelectorAll("button")).some((b) => b.textContent === "Unlock")).toBe(true);
  });
});

// A session is planned until the DM starts it, with the
// button or by opening play mode, and the header says which state it is in.
describe("SessionEditor start", () => {
  const button = (text: string): HTMLButtonElement | undefined =>
    Array.from(container.querySelectorAll("button")).find((b) => b.textContent === text);

  async function openPlanned(): Promise<void> {
    row = { ...row, started: false };
    await act(async () => queryClient.resetQueries({ queryKey: ["sessions", 1] }));
    await waitFor(() => button("Start session") !== undefined);
  }

  it("has no start button on a started session, and says it is started", () => {
    expect(button("Start session")).toBeUndefined();
    expect(container.textContent).toContain("Started");
  });

  it("starts a planned session with the button, and then shows it started", async () => {
    await openPlanned();
    expect(container.textContent).toContain("Planned");
    await act(async () => button("Start session")!.click());
    await waitFor(() => button("Start session") === undefined);
    expect(starts).toEqual(["/api/sessions/1/start"]);
    expect(container.textContent).toContain("Started");
  });

  it("starts a planned session when the DM opens play mode", async () => {
    await openPlanned();
    await act(async () => button("Play")!.click());
    await waitFor(() => starts.length === 1);
    await waitFor(() => button("Start session") === undefined);
  });

  // A scene set to in progress (in Planning, or by the MCP) opens the editor in
  // Play without the toggle; that is playing the session, so it starts too.
  it("starts a planned session that opens straight in play mode, once", async () => {
    await act(async () => root.unmount());
    row = { ...row, started: false, data: SessionDataSchema.parse({ ...row.data, encounters: [newEncounter({ status: "started" })] }) };
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    root = createRoot(container);
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <SessionEditor sessionId={1} />
        </QueryClientProvider>,
      );
    });
    await waitFor(() => starts.length === 1);
    expect(button("Play")!.getAttribute("aria-pressed")).toBe("true");
    await waitFor(() => (container.textContent ?? "").includes("Started"));
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(starts).toEqual(["/api/sessions/1/start"]);
  });

  it("does not start a started session again when the DM opens play mode", async () => {
    await act(async () => button("Play")!.click());
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(starts).toEqual([]);
  });
});

describe("SessionEditor in a ready campaign", () => {
  const button = (text: string): HTMLButtonElement | undefined =>
    Array.from(container.querySelectorAll("button")).find((b) => b.textContent === text);

  afterEach(() => {
    owned.campaign = undefined;
  });

  it("plans only: no start, lock or play, and Back goes to the admin's catalog", async () => {
    await act(async () => root.unmount());
    owned.campaign = { id: 9, name: "Frostnatt", catalogStatus: "draft" };
    row = { ...row, started: false };
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    root = createRoot(container);
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <SessionEditor sessionId={1} />
        </QueryClientProvider>,
      );
    });
    await waitFor(() => button("← Frostnatt") !== undefined);
    expect(button("Start session")).toBeUndefined();
    expect(button("Lock session")).toBeUndefined();
    expect(button("Play")).toBeUndefined();
    push.mockClear();
    await act(async () => button("← Frostnatt")!.click());
    await waitFor(() => push.mock.calls.length > 0);
    expect(push).toHaveBeenCalledWith("/published-campaigns/9?tab=sessions");
    expect(starts).toEqual([]);
  });
});
