// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CharacterDataSchema, type CharacterData } from "@/lib/schemas/character";
import { getRules } from "@/lib/domain/rules";
import { translate } from "@/lib/i18n";
import { useLocaleStore } from "@/stores/locale-store";
import { ShopActionSchema, type ShopDmOffer } from "@/lib/schemas/shop";
import type { ShopRules } from "@/systems/types";
import { ShopBuyDm } from "./shop-buy-dm";

// The custom shop's Buy tab: the DM's ticked items with their price and how
// many are left. Buy is off for a sold-out item and one the character already
// has; Buy sends the stash entry, its name and the price shown.

let container: HTMLDivElement;
let root: Root;
const SHOP: ShopRules = getRules().shop!;
const shield = { name: "Drakskölden", type: "shield" as const, ac: 3, hp: 8, maxHp: 8, description: "Fjäll" };
const ITEMS: ShopDmOffer[] = [
  { stashId: 4, price: "1 gp", stock: 2, equipment: shield },
  { stashId: 5, price: "5 sp", stock: 0, equipment: { name: "Ringen", type: "misc" } },
  { stashId: 6, price: "2 sp", stock: 1, equipment: { name: "Kappan", type: "misc" } },
];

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

const render = (data: CharacterData, onBuy = vi.fn(async () => true), items = ITEMS) =>
  act(async () => root.render(<ShopBuyDm items={items} data={data} shop={SHOP} wealth={1_000_000} busy={false} onBuy={onBuy} />));
const buttons = (): HTMLButtonElement[] => [...container.querySelectorAll("button")];
const openRow = async (name: string): Promise<void> => {
  const row = buttons().find((b) => b.textContent?.startsWith(name));
  if (!row) throw new Error(`no row ${name}`);
  await act(async () => row.click());
};
const buyButton = (): HTMLButtonElement | undefined => buttons().find((b) => b.textContent?.startsWith("Buy for"));

describe("ShopBuyDm", () => {
  it("buys one: sends the entry, its name and the price shown", async () => {
    const onBuy = vi.fn(async () => true);
    await render(CharacterDataSchema.parse({}), onBuy);
    expect(container.textContent).toContain(translate("shop.customHint", "en"));
    expect(container.textContent).toContain(translate("shop.stockLeft", "en", { count: 2 }));
    await openRow("Drakskölden");
    expect(container.textContent).toContain("Fjäll");
    expect(buyButton()?.disabled).toBe(false);
    await act(async () => buyButton()?.click());
    expect(onBuy).toHaveBeenCalledWith({ action: "buyDm", stashId: 4, name: "Drakskölden", expected: 10_000 }, translate("shop.boughtDm", "en", { item: "Drakskölden" }));
  });

  it("turns Buy off for a sold-out item and one the character already has", async () => {
    await render(CharacterDataSchema.parse({ dmEquipment: [{ name: "Kappan", type: "misc", stashId: 6 }] }));
    await openRow("Ringen");
    expect(buyButton()?.disabled).toBe(true);
    expect(container.textContent).toContain(translate("shop.soldOut", "en"));
    await openRow("Kappan");
    expect(buyButton()?.disabled).toBe(true);
    expect(container.textContent).toContain(translate("shop.alreadyHeld", "en"));
  });

  it("colours a closed row's price by why it can or cannot be bought, and names a held item without opening it", async () => {
    const data = CharacterDataSchema.parse({ dmEquipment: [{ name: "Kappan", type: "misc", stashId: 6 }] });
    // 6,000 cp: the shield (10,000) is too dear, the sold-out ring (5,000) would be affordable.
    await act(async () => root.render(<ShopBuyDm items={ITEMS} data={data} shop={SHOP} wealth={6_000} busy={false} onBuy={vi.fn(async () => true)} />));
    const price = (name: string) => buttons().find((b) => b.textContent?.startsWith(name))!.querySelector(".font-mono")!.className;
    expect(price("Drakskölden")).toContain("text-accent-red");
    expect(price("Ringen")).toContain("text-text-faint");
    expect(price("Kappan")).toContain("text-text-faint");
    expect(buttons().find((b) => b.textContent?.startsWith("Kappan"))!.textContent).toContain(translate("shop.alreadyHeld", "en"));
    await act(async () => root.render(<ShopBuyDm items={ITEMS} data={CharacterDataSchema.parse({})} shop={SHOP} wealth={1_000_000} busy={false} onBuy={vi.fn(async () => true)} />));
    expect(price("Drakskölden")).toContain("text-accent-gold");
    expect(price("Ringen")).toContain("text-text-faint");
  });

  it("buys an item with a name longer than a request takes, sending the name cut to fit", async () => {
    const onBuy = vi.fn(async () => true);
    const long = "L".repeat(250);
    await render(CharacterDataSchema.parse({}), onBuy, [{ stashId: 9, price: "1 sp", stock: 1, equipment: { name: long, type: "misc" } }]);
    await openRow(long);
    await act(async () => buyButton()?.click());
    const body = { action: "buyDm", stashId: 9, name: "L".repeat(200), expected: 100 };
    expect(onBuy).toHaveBeenCalledWith(body, expect.any(String));
    expect(ShopActionSchema.safeParse(body).success).toBe(true);
  });

  it("says so when the DM sells nothing", async () => {
    await render(CharacterDataSchema.parse({}), vi.fn(async () => true), []);
    expect(container.textContent).toContain(translate("shop.customNothing", "en"));
  });
});
