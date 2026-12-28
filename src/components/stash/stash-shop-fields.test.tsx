// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getRules } from "@/lib/domain/rules";
import { translate } from "@/lib/i18n";
import { useLocaleStore } from "@/stores/locale-store";
import type { StashShop } from "@/lib/schemas/shop";
import type { ShopRules } from "@/systems/types";
import { stashShopChanges } from "@/lib/stash/shop-fields";
import { StashShopFields } from "./stash-shop-fields";

// The DM's price, stock and tick for the custom shop under a piece of DM
// equipment in the stash: the tick needs a price that reads, and Save sends
// only what changed (a cleared price unticks in the same request).

const api = vi.hoisted(() => ({ calls: [] as { path: string; body: unknown }[] }));
vi.mock("@/lib/api/client", async (original) => ({
  ...(await original<typeof import("@/lib/api/client")>()),
  api: async (path: string, init?: { body?: unknown }) => {
    api.calls.push({ path, body: init?.body });
    return { price: null, stock: 0, included: false };
  },
}));

let container: HTMLDivElement;
let root: Root;
const SHOP: ShopRules = getRules().shop!;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useLocaleStore.setState({ locale: "en" });
  api.calls = [];
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const render = (stored: StashShop) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return act(async () =>
    root.render(
      <QueryClientProvider client={qc}>
        <StashShopFields campaignId={7} stashId={3} stored={stored} shop={SHOP} />
      </QueryClientProvider>,
    ),
  );
};
const priceInput = () => container.querySelector<HTMLInputElement>('input[type="text"]')!;
const stockInput = () => container.querySelector<HTMLInputElement>('input[type="number"]')!;
const checkbox = () => container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
const saveButton = () => [...container.querySelectorAll("button")].find((b) => b.textContent === translate("common.save", "en"))!;
/** Types into a controlled input as React sees it. */
const type = async (input: HTMLInputElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

describe("StashShopFields", () => {
  it("keeps the tick off until the price reads as at least 1 cp", async () => {
    await render({ price: null, stock: 0, included: false });
    expect(checkbox().disabled).toBe(true);
    expect(container.textContent).toContain(translate("stash.shopNeedsPrice", "en"));
    await type(priceInput(), "0 gp");
    expect(checkbox().disabled).toBe(true);
    await type(priceInput(), "1 gp 5 sp");
    expect(checkbox().disabled).toBe(false);
    expect(container.textContent).toContain("1 gp 5 sp");
  });

  it("sends only the fields that changed", async () => {
    await render({ price: "1 gp", stock: 2, included: true });
    expect(saveButton().disabled).toBe(true);
    await type(stockInput(), "5");
    await act(async () => saveButton().click());
    expect(api.calls).toEqual([{ path: "/api/campaigns/7/stash/3/shop", body: { stock: 5 } }]);
  });

  it("unticks an item whose price is cleared, in the same request", async () => {
    await render({ price: "1 gp", stock: 2, included: true });
    await type(priceInput(), "");
    await act(async () => saveButton().click());
    expect(api.calls).toEqual([{ path: "/api/campaigns/7/stash/3/shop", body: { price: null, included: false } }]);
    expect(stashShopChanges({ price: "1 gp", stock: "2", included: true }, { price: "1 gp", stock: 2, included: true })).toEqual({});
    expect(stashShopChanges({ stock: "1.5" }, { price: "1 gp", stock: 2, included: true })).toBeNull();
  });

  it("says why Save is off for a stock that is no whole number 0 to 999, and links the hints to their fields", async () => {
    await render({ price: "1 gp", stock: 2, included: true });
    const message = translate("stash.shopStockInvalid", "en", { max: 999 });
    expect(container.textContent).not.toContain(message);
    expect(stockInput().getAttribute("aria-invalid")).toBeNull();
    for (const bad of ["", "-1", "1.5", "1000"]) {
      await type(stockInput(), bad);
      expect(saveButton().disabled).toBe(true);
      const alert = container.querySelector('[role="alert"]');
      expect(alert?.textContent).toBe(message);
      expect(stockInput().getAttribute("aria-invalid")).toBe("true");
      expect(stockInput().getAttribute("aria-describedby")).toBe(alert!.id);
    }
    await type(stockInput(), "999");
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(saveButton().disabled).toBe(false);
    const hint = document.getElementById(priceInput().getAttribute("aria-describedby")!);
    expect(hint?.textContent).toBe("1 gp");
    await type(priceInput(), "abc");
    expect(priceInput().getAttribute("aria-invalid")).toBe("true");
    expect(checkbox().getAttribute("aria-describedby")).toBe(
      [...container.querySelectorAll("p")].find((p) => p.textContent === translate("stash.shopNeedsPrice", "en"))!.id,
    );
  });

  it("never sends a stock the DM did not type, so a purchase meanwhile stands", async () => {
    await render({ price: "1 gp", stock: 3, included: true });
    await type(priceInput(), "2 gp");
    // A purchase lowers the stock while the form is open.
    await render({ price: "1 gp", stock: 2, included: true });
    expect(stockInput().value).toBe("2");
    await act(async () => saveButton().click());
    expect(api.calls).toEqual([{ path: "/api/campaigns/7/stash/3/shop", body: { price: "2 gp" } }]);
  });
});
