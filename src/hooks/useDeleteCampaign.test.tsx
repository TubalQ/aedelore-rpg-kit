// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, Suspense } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useCampaignDetail } from "@/hooks/useCampaignDetail";
import { useExcludedPlayers, usePlayerCampaignView } from "@/hooks/useCampaigns";

// Deleting a campaign from its own page. The page stays on screen
// until the router has moved on to the list, and nothing may ask the server
// about the deleted campaign in the meantime: every such request was a 404 in
// the console (the campaign, its players, its excluded players and the
// player view). The real page decides between the DM's and the player's view;
// only the two views are stubbed, each with the queries the real one runs.

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/components/campaign/campaign-detail", () => ({
  CampaignDetail: ({ campaignId }: { campaignId: number }) => {
    const { campaign, handleDelete } = useCampaignDetail(campaignId);
    useExcludedPlayers(campaignId);
    return (
      <button data-testid="delete" onClick={handleDelete}>
        {campaign?.name}
      </button>
    );
  },
}));
vi.mock("@/components/campaign/player-campaign-view", () => ({
  PlayerCampaignView: ({ campaignId }: { campaignId: number }) => {
    usePlayerCampaignView(campaignId);
    return <p data-testid="player-view" />;
  },
}));

const { default: CampaignPage } = await import("@/app/(app)/campaigns/[id]/page");

class FakeEventSource {
  static readonly CLOSED = 2;
  static all: FakeEventSource[] = [];
  readyState = 0;
  onmessage: ((e: MessageEvent<string>) => void) | null = null;
  onerror: (() => void) | null = null;
  private listeners = new Map<string, () => void>();
  constructor(readonly url: string) {
    FakeEventSource.all.push(this);
  }
  addEventListener(type: string, fn: () => void): void {
    this.listeners.set(type, fn);
  }
  close(): void {
    this.readyState = FakeEventSource.CLOSED;
  }
  emit(type: string): void {
    if (this.readyState !== FakeEventSource.CLOSED) this.listeners.get(type)?.();
  }
}

const ID = 15;
const campaign = { id: ID, name: "Dragon Road", description: "", userId: "dm", shareCode: null, role: "dm" };

let deleted: boolean;
let deleteSent: number;
/** How long the DELETE's answer takes after the stream said "gone". */
let answerDelay: number;
let gets: { url: string; at: number }[];

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

async function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = String(input);
  const method = init?.method ?? "GET";
  if (method === "DELETE" && url === `/api/campaigns/${ID}`) {
    deleteSent = Date.now();
    deleted = true;
    // The server tells the stream the campaign is gone while the answer is on its way.
    FakeEventSource.all.forEach((s) => s.emit("gone"));
    await new Promise((r) => setTimeout(r, answerDelay));
    return json({ success: true });
  }
  gets.push({ url, at: Date.now() });
  if (url === "/api/campaigns") return json(deleted ? [] : [campaign]);
  if (!url.startsWith(`/api/campaigns/${ID}`)) return json({ error: `unexpected ${url}` }, 500);
  if (deleted) return json({ error: "Not found" }, 404);
  if (url === `/api/campaigns/${ID}`) return json(campaign);
  return json([]);
}

let root: Root;
let qc: QueryClient;

async function waitFor(check: () => boolean, ms = 3000): Promise<void> {
  const until = Date.now() + ms;
  while (!check()) {
    if (Date.now() > until) throw new Error("waitFor timed out");
    await act(() => new Promise((r) => setTimeout(r, 20)));
  }
}

const deleteButton = (): HTMLButtonElement | null => document.querySelector<HTMLButtonElement>('[data-testid="delete"]');
const asked = (since: number): string[] => gets.filter((g) => g.at >= since && g.url.startsWith(`/api/campaigns/${ID}`)).map((g) => g.url);

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  deleted = false;
  deleteSent = Infinity;
  answerDelay = 0;
  gets = [];
  push.mockReset();
  FakeEventSource.all = [];
  vi.stubGlobal("EventSource", FakeEventSource);
  vi.stubGlobal("fetch", vi.fn(fakeFetch));
  vi.stubGlobal("confirm", () => true);
  qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const params = Promise.resolve({ id: String(ID) });
  await act(async () =>
    root.render(
      <QueryClientProvider client={qc}>
        <Suspense fallback={null}>
          <CampaignPage params={params} />
        </Suspense>
      </QueryClientProvider>,
    ),
  );
  await waitFor(() => deleteButton()?.textContent === "Dragon Road");
  await waitFor(() => gets.some((g) => g.url.endsWith("/excluded")));
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
  qc.clear();
  vi.unstubAllGlobals();
});

describe("deleting a campaign from its own page", () => {
  async function deleteAndWait(): Promise<void> {
    await act(async () => deleteButton()!.click());
    await waitFor(() => push.mock.calls.length > 0);
    expect(push).toHaveBeenCalledWith("/campaigns");
    // Past the stream's 250 ms debounce, and a render or two of the page.
    await act(() => new Promise((r) => setTimeout(r, 400)));
  }

  it("asks nothing more about the campaign while the page waits for the router", async () => {
    await deleteAndWait();
    expect(asked(deleteSent)).toEqual([]);
    // The page still shows the campaign, not the player view of a campaign it is not in.
    expect(document.querySelector('[data-testid="player-view"]')).toBeNull();
    expect(FakeEventSource.all.every((s) => s.readyState === FakeEventSource.CLOSED)).toBe(true);
  });

  it("does not refetch on the stream's gone when the answer comes after the debounce", async () => {
    answerDelay = 350;
    await deleteAndWait();
    expect(asked(deleteSent)).toEqual([]);
  });

  it("forgets the campaign once its page is gone, and the list no longer has it", async () => {
    await act(async () => deleteButton()!.click());
    await waitFor(() => push.mock.calls.length > 0);
    await act(async () => root.unmount());
    root = createRoot(document.createElement("div"));

    expect(qc.getQueryCache().findAll({ queryKey: ["campaigns", ID] })).toEqual([]);
    const list = qc.getQueryState(["campaigns"]);
    expect(qc.getQueryData<{ id: number }[]>(["campaigns"])?.map((c) => c.id)).toEqual([]);
    expect(list?.isInvalidated || list?.fetchStatus === "fetching").toBe(true);
  });
});
