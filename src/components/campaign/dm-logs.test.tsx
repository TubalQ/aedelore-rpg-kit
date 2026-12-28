// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { translate } from "@/lib/i18n";
import { useLocaleStore } from "@/stores/locale-store";
import { useToastStore } from "@/stores/toast-store";
import type { ShopLogEntry } from "@/lib/db/queries/shop";
import type { TheftLogEntry } from "@/lib/db/queries/steal";
import { DmShopLog } from "./dm-shop-log";
import { DmTheftLog } from "./dm-theft-log";

// The DM's shop and theft logs: a sale shows in the shop log, and each
// log has a "Clear log" button that asks first and clears only after a yes
// (DELETE on the log's route); an empty log has no button.

let container: HTMLDivElement;
let root: Root;
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
// A clear answers with what it removed; the log read again after it is empty.
const fetchMock = vi.fn(async (path: string, init?: RequestInit) =>
  init?.method === "DELETE" ? json({ removed: 1, kept: 0 }) : json(path.endsWith("/thefts") ? { thefts: [] } : { entries: [] }),
);

const SALE: ShopLogEntry = { id: 1, at: "2026-12-12T10:00:00.000Z", character: "Säljaren", action: "sell", kind: "weapon", itemName: "Club", quantity: 2, price: 100 };
const ROLL: TheftLogEntry = {
  id: 1, at: "2026-12-12T10:00:00.000Z", thief: "Tjuven", target: "Offret", step: "open", itemName: null,
  natural: 3, skill: 1, bonus: 0, total: 4, dc: 13, success: false, carried: true,
};

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useLocaleStore.setState({ locale: "en" });
  useToastStore.setState({ toasts: [] });
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function render(ui: React.ReactNode, seed: (qc: QueryClient) => void): Promise<void> {
  const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  seed(qc);
  return act(async () => root.render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>));
}
const clearButton = () => [...container.querySelectorAll("button")].find((b) => b.textContent === translate("campaign.clearLog", "en"));
const deletes = () => fetchMock.mock.calls.filter((call) => (call as unknown[])[1] && ((call as unknown[])[1] as RequestInit).method === "DELETE").map((call) => (call as unknown[])[0]);

describe("the DM's logs", () => {
  it("shows a sale in the shop log, and clears the log only after the DM says yes", async () => {
    await render(<DmShopLog campaignId={4} />, (qc) => qc.setQueryData(["campaigns", 4, "characters", "shop-log"], { entries: [SALE] }));
    expect(container.textContent).toContain(translate("campaign.shopLogSell", "en", { character: "Säljaren", count: 2, item: "Club" }));
    expect(container.textContent).toContain(translate("campaign.shopLogHint", "en", { keep: 50 }));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    await act(async () => clearButton()?.click());
    expect(confirm).toHaveBeenCalledWith(translate("campaign.clearShopLogConfirm", "en"));
    expect(deletes()).toEqual([]);
    confirm.mockReturnValue(true);
    await act(async () => clearButton()?.click());
    expect(deletes()).toEqual(["/api/campaigns/4/shop/log"]);
  });

  it("clears the theft log after a yes, warning that unseen failed attempts stay", async () => {
    await render(<DmTheftLog campaignId={4} />, (qc) => qc.setQueryData(["campaigns", 4, "characters", "thefts"], { thefts: [ROLL] }));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    await act(async () => clearButton()?.click());
    expect(confirm).toHaveBeenCalledWith(translate("campaign.clearTheftLogConfirm", "en"));
    expect(deletes()).toEqual(["/api/campaigns/4/thefts"]);
    expect(useToastStore.getState().toasts.map((x) => x.message)).toEqual([translate("campaign.logCleared", "en")]);
  });

  it("says how many unseen failed attempts stayed when the theft log keeps some", async () => {
    fetchMock.mockImplementationOnce(async () => json({ removed: 0, kept: 2 }));
    await render(<DmTheftLog campaignId={4} />, (qc) => qc.setQueryData(["campaigns", 4, "characters", "thefts"], { thefts: [ROLL] }));
    vi.spyOn(window, "confirm").mockReturnValue(true);
    await act(async () => clearButton()?.click());
    expect(deletes()).toEqual(["/api/campaigns/4/thefts"]);
    const messages = useToastStore.getState().toasts.map((x) => x.message);
    expect(messages).toEqual([translate("campaign.theftLogClearedKept", "en", { kept: 2 })]);
    expect(messages).not.toContain(translate("campaign.logCleared", "en"));
  });

  it("has no button for an empty log", async () => {
    await render(<DmShopLog campaignId={4} />, (qc) => qc.setQueryData(["campaigns", 4, "characters", "shop-log"], { entries: [] }));
    expect(clearButton()).toBeUndefined();
  });
});
