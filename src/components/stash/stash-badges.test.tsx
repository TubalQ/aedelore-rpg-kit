// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useLocaleStore } from "@/stores/locale-store";
import type { StashEntry } from "@/lib/schemas/stash";
import type { StashShop } from "@/lib/schemas/shop";
import { StashShopBadge } from "./stash-badges";

// The tag in the stash list on a piece of DM equipment ticked into the custom
// shop shows both its price and how many are left, so the DM sees the offer
// without opening the item.

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useLocaleStore.setState({ locale: "en" });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const entry = (shop: StashShop | null): StashEntry => ({
  id: 1,
  kind: "equipment",
  data: { name: "Helm", type: "armor" },
  sortOrder: 0,
  createdAt: "2026-12-13T00:00:00.000Z",
  updatedAt: "2026-12-13T00:00:00.000Z",
  placements: [],
  holders: [],
  uses: [],
  links: [],
  inTrash: false,
  shop,
});

const render = async (shop: StashShop | null): Promise<string> => {
  await act(async () => root.render(<StashShopBadge entry={entry(shop)} />));
  return container.textContent ?? "";
};

describe("StashShopBadge", () => {
  it("shows the price and the stock left", async () => {
    expect(await render({ price: "2 gp", stock: 1, included: true })).toBe("Shop: 2 gp, 1 left");
  });

  it("shows the price on a sold-out item", async () => {
    expect(await render({ price: "1 gp 5 sp", stock: 0, included: true })).toMatch(/^Shop: .+, sold out$/);
    expect(container.textContent).not.toBe("Shop: , sold out");
  });

  it("shows nothing for an item not ticked into the shop", async () => {
    expect(await render({ price: "2 gp", stock: 3, included: false })).toBe("");
    expect(await render(null)).toBe("");
  });
});
