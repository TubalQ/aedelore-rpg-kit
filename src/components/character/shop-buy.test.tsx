// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CharacterDataSchema, type CharacterData } from "@/lib/schemas/character";
import { activeSystem } from "@/systems";
import { getSystem, setSystem } from "@/systems/runtime";
import { getRules } from "@/lib/domain/rules";
import { translate } from "@/lib/i18n";
import { useLocaleStore } from "@/stores/locale-store";
import type { ShopRules } from "@/systems/types";
import type { ShopStockOffer } from "@/lib/schemas/shop";
import { ShopBuy } from "./shop-buy";

// The shop's Buy for a potion is off at the potion's cap,
// with the sheet's "you carry as many as you can", and how many stops at the
// room that is left, as the sheet's + does. The server stays the authority.
// The living shop: the list is the visit's stored stock, with an arrow for a
// price above or below the usual, how many are left, sold out, and the day's
// find first under its own heading.

const POTIONS = [{ id: "heal", name: "Heal", labelSv: "Läkning", effect: "", start: 0, max: 3, cost: "1 cp", shop: "small" as const }];

let container: HTMLDivElement;
let root: Root;
let shop: ShopRules;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useLocaleStore.setState({ locale: "en" });
  setSystem({ ...getSystem(), potions: { potions: POTIONS } });
  shop = getRules().shop!;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  setSystem(activeSystem);
});

const offer = (over: Partial<ShopStockOffer>): ShopStockOffer => ({
  kind: "weapon",
  name: "Club",
  group: "Simple Melee",
  detail: "",
  listBase: 100,
  catalogBase: 100,
  base: 100,
  stock: 3,
  soldOut: false,
  deal: false,
  ...over,
});
const STOCK: ShopStockOffer[] = [offer({}), offer({ kind: "potion", name: "heal", group: "potion", listBase: 1, catalogBase: 1, base: 1, stock: 8 })];

const onBuy = vi.fn(async () => true);
const render = (data: CharacterData, stock: readonly ShopStockOffer[] = STOCK, haggle = 0) =>
  act(async () => root.render(<ShopBuy stock={stock} data={data} shop={shop} haggle={haggle} wealth={1_000_000} busy={false} onBuy={onBuy} />));
const buttons = (): HTMLButtonElement[] => [...container.querySelectorAll("button")];
const openHeal = async (): Promise<void> => {
  const row = buttons().find((b) => b.textContent?.startsWith("Heal"));
  if (!row) throw new Error("no Heal row");
  await act(async () => row.click());
};
const buyButton = (): HTMLButtonElement | undefined => buttons().find((b) => b.textContent?.startsWith("Buy for"));
const plus = (): HTMLButtonElement | undefined => buttons().find((b) => b.getAttribute("aria-label") === `${translate("common.increase", "en")} Heal`);

describe("ShopBuy, a potion at its cap", () => {
  it("turns Buy off with the sheet's hint when the character carries as many as it can", async () => {
    await render(CharacterDataSchema.parse({ potions: { heal: 3 } }));
    await openHeal();
    expect(buyButton()?.disabled).toBe(true);
    expect(container.textContent).toContain(translate("potions.atMax", "en"));
    expect(container.textContent).not.toContain(translate("shop.tooPoor", "en"));
  });

  it("stops how many at the room that is left, and buys that many", async () => {
    await render(CharacterDataSchema.parse({ potions: { heal: 1 } }));
    await openHeal();
    expect(buyButton()?.disabled).toBe(false);
    expect(container.textContent).not.toContain(translate("potions.atMax", "en"));
    await act(async () => plus()?.click());
    expect(plus()?.disabled).toBe(true);
    await act(async () => buyButton()?.click());
    expect(onBuy).toHaveBeenCalledWith(expect.objectContaining({ action: "buy", kind: "potion", name: "heal", quantity: 2 }), expect.any(String));
  });

  it("leaves gear without a cap", async () => {
    await render(CharacterDataSchema.parse({ potions: { heal: 3 } }));
    const club = buttons().find((b) => b.textContent?.startsWith("Club"));
    await act(async () => club?.click());
    expect(buyButton()?.disabled).toBe(false);
    expect(plus()).toBeUndefined();
  });
});

describe("ShopBuy, the visit's stock", () => {
  const data = () => CharacterDataSchema.parse({});

  it("shows how many are left and stops how many there", async () => {
    await render(data(), [offer({ stock: 2 })]);
    expect(container.textContent).toContain(translate("shop.stockLeft", "en", { count: 2 }));
    const club = buttons().find((b) => b.textContent?.startsWith("Club"));
    await act(async () => club?.click());
    const more = (): HTMLButtonElement | undefined => buttons().find((b) => b.getAttribute("aria-label") === `${translate("common.increase", "en")} Club`);
    await act(async () => more()?.click());
    expect(more()?.disabled).toBe(true);
  });

  it("marks a sold-out item and turns its Buy off", async () => {
    await render(data(), [offer({ stock: 0, soldOut: true })]);
    expect(container.textContent).toContain(translate("shop.soldOut", "en"));
    const club = buttons().find((b) => b.textContent?.startsWith("Club"));
    await act(async () => club?.click());
    expect(buyButton()?.disabled).toBe(true);
  });

  it("names a price below or above the usual with an arrow, and none for the usual price", async () => {
    await render(data(), [offer({ name: "Club", base: 90 }), offer({ name: "Dagger", base: 110 }), offer({ name: "Mace", base: 100 })]);
    const arrows = [...container.querySelectorAll('[role="img"]')].map((e) => e.getAttribute("aria-label"));
    expect(arrows).toEqual([translate("shop.priceLower", "en"), translate("shop.priceHigher", "en")]);
  });

  it("lists the day's find first, under its own heading, with its mark", async () => {
    await render(data(), [offer({ name: "Mace" }), offer({ name: "Club", deal: true, base: 60, stock: 1 })]);
    const headings = [...container.querySelectorAll("h4")].map((h) => h.textContent);
    expect(headings[0]).toBe(translate("shop.deal", "en"));
    expect(buttons()[0].textContent).toContain("Club");
  });

  it("prices with the visit's haggle as the server does: one change in percent, rounded up once", async () => {
    await render(data(), [offer({ kind: "potion", name: "heal", group: "potion", listBase: 15, catalogBase: 15, base: 15 })], -10);
    expect(container.textContent).toContain("14 cp");
  });

  it("leaves out a potion the character's class does not have", async () => {
    setSystem({ ...getSystem(), potions: { potions: [{ ...POTIONS[0], onlyClasses: ["Mage"] }] } });
    await render(CharacterDataSchema.parse({ class: "Warrior" }));
    expect(buttons().some((b) => b.textContent?.startsWith("Heal"))).toBe(false);
    expect(buttons().some((b) => b.textContent?.startsWith("Club"))).toBe(true);
  });
});

describe("ShopBuy in a further language", () => {
  it("names the weapon's kind in the line under it", async () => {
    setSystem({ ...getSystem(), texts: { weapons: { es: { "Simple Melee": "Cuerpo a cuerpo simple" } } } });
    useLocaleStore.setState({ locale: "es" });
    await render(CharacterDataSchema.parse({}), [offer({ group: "Martial Melee", detail: "1d6 · Simple Melee · 1" })]);
    expect(container.textContent).toContain("1d6 · Cuerpo a cuerpo simple · 1");
  });
});
