// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useLocaleStore } from "@/stores/locale-store";
import { translate } from "@/lib/i18n";
import { shopKey } from "@/hooks/useShop";
import type { ShopState } from "@/lib/schemas/shop";
import { DmShopControl } from "./dm-shop";

// The DM's shop control: a button per size, the custom shop among them; Close
// while any shop is open; and under an open custom shop the ticked items
// with price and stock, or how to add some.

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useLocaleStore.setState({ locale: "sv" });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const render = (state: ShopState) => {
  const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  qc.setQueryData(shopKey(7), state);
  return act(async () =>
    root.render(
      <QueryClientProvider client={qc}>
        <DmShopControl campaignId={7} />
      </QueryClientProvider>,
    ),
  );
};
const labels = () => [...container.querySelectorAll("button")].map((b) => b.textContent);

describe("DmShopControl", () => {
  it("has four sizes to open and no Close while the shop is closed", async () => {
    await render({ size: null });
    expect(labels()).toEqual(["Liten", "Medel", "Stor", "Custom"].map((size) => translate("campaign.shopOpen", "sv", { size })));
  });

  it("shows Close and the empty hint for an open custom shop with nothing ticked", async () => {
    await render({ size: "custom", items: [] });
    expect(labels()).toContain(translate("campaign.shopClose", "sv"));
    expect(container.textContent).toContain(translate("campaign.shopIsOpen", "sv", { size: "Custom" }));
    expect(container.textContent).toContain(translate("campaign.shopCustomEmpty", "sv"));
  });

  it("lists the ticked items with price and stock, and a sold-out one", async () => {
    await render({
      size: "custom",
      items: [
        { stashId: 4, price: "1 gp", stock: 2, equipment: { name: "Drakskölden", type: "shield" } },
        { stashId: 5, price: "5 sp", stock: 0, equipment: { name: "Ringen", type: "misc" } },
      ],
    });
    expect(container.textContent).toContain(translate("campaign.shopCustomItem", "sv", { item: "Drakskölden", price: "1 gp", count: 2 }));
    expect(container.textContent).toContain("Ringen: 5 sp, slutsåld");
    expect(container.textContent).toContain(translate("campaign.shopCustomItemSoldOut", "sv", { item: "Ringen", price: "5 sp" }));
  });

  const VISIT: ShopState = {
    size: "medium",
    visit: 3,
    stock: [
      { kind: "weapon", name: "Club", group: "Simple Melee", detail: "", listBase: 100, catalogBase: 100, base: 60, stock: 1, soldOut: false, deal: true },
      { kind: "armor", name: "Leather Cap", group: "head", detail: "", listBase: 200, catalogBase: 200, base: 220, stock: 0, soldOut: true, deal: false },
    ],
    merchant: { id: "jane-trader", name: "Jane Trader", race: "Human", lineEn: "She knits.", lineSv: "Hon stickar." },
    haggles: [
      { characterId: 1, character: "Ylva", natural: 17, total: 20, success: true, percent: -10 },
      { characterId: 2, character: "Bror", natural: 2, total: 5, success: false, percent: 10 },
    ],
  };

  it("offers Reroll beside Close for an open catalog size, and keeps the open size's button off", async () => {
    await render(VISIT);
    expect(labels()).toContain(translate("campaign.shopReroll", "sv"));
    expect(labels()).toContain(translate("campaign.shopClose", "sv"));
    const medium = [...container.querySelectorAll("button")].find((b) => b.textContent === translate("campaign.shopOpen", "sv", { size: "Medel" }));
    expect(medium?.disabled).toBe(true);
  });

  it("names the merchant with their line, and renames them in a field with Save and Reset", async () => {
    await render(VISIT);
    expect(container.textContent).toContain("Jane Trader");
    expect(container.textContent).toContain("Hon stickar.");
    const edit = container.querySelector<HTMLButtonElement>(`button[aria-label="${translate("campaign.shopMerchantEdit", "sv")}"]`);
    await act(async () => edit?.click());
    expect(container.querySelector<HTMLInputElement>("form input")?.value).toBe("Jane Trader");
    expect(labels()).toEqual(expect.arrayContaining([translate("common.save", "sv"), translate("campaign.shopMerchantReset", "sv")]));
  });

  it("folds the visit's stock with price, stock and the find, and lists the haggles", async () => {
    await render(VISIT);
    expect(container.querySelector("details summary")?.textContent).toBe(translate("campaign.shopStock", "sv", { count: 2 }));
    expect(container.textContent).toContain(translate("shop.deal", "sv"));
    expect(container.textContent).toContain(translate("shop.soldOut", "sv"));
    expect(container.textContent).toContain(translate("campaign.shopHaggleWon", "sv", { character: "Ylva", percent: 10 }));
    expect(container.textContent).toContain(translate("campaign.shopHaggleLost", "sv", { character: "Bror", percent: 10 }));
  });

  it("has no Reroll and no stock for the custom shop", async () => {
    await render({ size: "custom", items: [] });
    expect(labels()).not.toContain(translate("campaign.shopReroll", "sv"));
    expect(container.querySelector("details")).toBeNull();
  });
});

