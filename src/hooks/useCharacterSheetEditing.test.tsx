// @vitest-environment jsdom
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useCharacter } from "./useCharacters";
import { useCharacterSheetEditing, type CharacterSheetEditing } from "./useCharacterSheetEditing";
import { apiErrorBody } from "@/lib/api/error-codes";
import { mergeAgainstBase } from "@/lib/domain/character-patch";
import { useToastStore } from "@/stores/toast-store";

// The key a save is refused for is dropped
// from the sheet's queue and shows the stored value again; the rest is saved.

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

type Rec = Record<string, unknown>;
let stored: Rec;
// Holds the next PUT until opened: a save in flight while the user goes on.
let gate: Promise<void> | null = null;
const requests: { method: string; body: Rec | null }[] = [];

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

async function fakeFetch(_input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const method = init?.method ?? "GET";
  const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Rec) : null;
  requests.push({ method, body });
  if (method === "GET") return json(200, { id: 1, name: "Aria", data: stored });
  const data = (body?.data ?? {}) as Rec;
  if (typeof data.gold === "number" && !Number.isInteger(data.gold)) {
    return json(400, apiErrorBody("invalidDataField", { field: "gold", problem: "Invalid input: expected int" }));
  }
  if (gate) {
    const held = gate;
    gate = null;
    await held;
  }
  // As the server: merged against the base the save carries.
  const merged = mergeAgainstBase(stored, data, (body?.base ?? {}) as Rec, (body?.tried ?? {}) as Rec);
  stored = { ...stored, ...merged.patch };
  return json(200, { id: 1, name: "Aria", data: stored, ...(merged.conflicts.length > 0 ? { conflicts: merged.conflicts } : {}) });
}

function Sheet({ onReady }: { onReady: (e: CharacterSheetEditing) => void }): null {
  const { data: char } = useCharacter(1);
  const editing = useCharacterSheetEditing(1, char?.data);
  useEffect(() => {
    onReady(editing);
  });
  return null;
}

async function waitFor(check: () => boolean, ms = 2000): Promise<void> {
  const until = Date.now() + ms;
  while (!check()) {
    if (Date.now() > until) throw new Error("waitFor timed out");
    await act(() => new Promise((r) => setTimeout(r, 10)));
  }
}

describe("the character sheet after a refused key", () => {
  let root: Root;
  let editing: CharacterSheetEditing | null = null;

  beforeEach(() => {
    stored = { gold: 5, background: "" };
    requests.length = 0;
    vi.stubGlobal("fetch", vi.fn(fakeFetch));
    useToastStore.setState({ toasts: [] });
    root = createRoot(document.createElement("div"));
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  });

  it("shows the stored gold again, saves the background, and fetches the sheet anew", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () =>
      root.render(
        <QueryClientProvider client={queryClient}>
          <Sheet onReady={(e) => (editing = e)} />
        </QueryClientProvider>,
      ),
    );
    await waitFor(() => editing?.localData?.gold === 5);

    act(() => editing!.handleImmediate({ gold: 1.5, background: "Met the miller" }));
    expect(editing!.localData?.gold).toBe(1.5);
    await waitFor(() => editing!.autosave.status === "saved");

    const puts = requests.filter((r) => r.method === "PUT").map((r) => r.body?.data);
    expect(puts).toEqual([{ gold: 1.5, background: "Met the miller" }, { background: "Met the miller" }]);
    expect(editing!.localData?.gold).toBe(5);
    expect(editing!.localData?.background).toBe("Met the miller");
    expect(stored).toEqual({ gold: 5, background: "Met the miller" });
    // A GET after the first one: the sheet is read anew.
    await waitFor(() => requests.filter((r) => r.method === "GET").length >= 2);
    expect(useToastStore.getState().toasts.map((t) => t.variant)).toEqual(["error"]);

    // A correcting save of the same key goes through, with no stale base.
    act(() => editing!.handleImmediate({ gold: 7 }));
    await waitFor(() => stored.gold === 7);
    const last = requests.filter((r) => r.method === "PUT").at(-1);
    expect(last?.body).toMatchObject({ data: { gold: 7 }, base: { gold: 5 } });
    expect(last?.body).not.toHaveProperty("tried");
  });
});

describe("a stale sheet whose save the server merged", () => {
  let root: Root;
  let editing: CharacterSheetEditing | null = null;

  beforeEach(() => {
    stored = { hp: 10, maxHp: 16 };
    gate = null;
    requests.length = 0;
    vi.stubGlobal("fetch", vi.fn(fakeFetch));
    useToastStore.setState({ toasts: [] });
    root = createRoot(document.createElement("div"));
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  });

  /** The sheet shows hp 10; then another tab stores `now` without this one hearing of it. */
  async function staleSheet(now: number): Promise<() => void> {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () =>
      root.render(
        <QueryClientProvider client={queryClient}>
          <Sheet onReady={(e) => (editing = e)} />
        </QueryClientProvider>,
      ),
    );
    await waitFor(() => editing?.localData?.hp === 10);
    stored = { ...stored, hp: now };
    let open: () => void = () => {};
    gate = new Promise((r) => { open = r; });
    return open;
  }

  const press = (step: number): void => {
    act(() => editing!.handleImmediate({ hp: editing!.localData!.hp + step }));
  };

  async function settled(): Promise<void> {
    await waitFor(() => editing!.autosave.status === "saved" && editing!.autosave.dirtyKeys().size === 0);
  }

  it("three '+' on a full 16/16 leave it at 16, on the server and on the sheet", async () => {
    const open = await staleSheet(16);
    press(1);
    await waitFor(() => requests.some((r) => r.method === "PUT"));
    press(1);
    press(1);
    expect(editing!.localData?.hp).toBe(13);
    open();
    await settled();
    expect(stored.hp).toBe(16);
    expect(editing!.localData?.hp).toBe(16);
  });

  it("a '-3' made while another tab raised HP lands as -3 on the raised value", async () => {
    const open = await staleSheet(16);
    press(-1);
    await waitFor(() => requests.some((r) => r.method === "PUT"));
    press(-1);
    press(-1);
    open();
    await settled();
    expect(stored.hp).toBe(13);
    expect(editing!.localData?.hp).toBe(13);
  });
});
