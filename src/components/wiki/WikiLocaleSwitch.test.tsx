// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LOCALES } from "@/lib/schemas/preferences";
import { useLocaleStore } from "@/stores/locale-store";

vi.mock("next/link", () => ({
  default: ({ href, children, prefetch, onClick, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean; onClick?: () => void }) => (
    <a href={href} data-prefetch={String(prefetch)} {...rest} onClick={(e) => { e.preventDefault(); onClick?.(); }}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/sv/wiki/nature", useSearchParams: () => new URLSearchParams("a=1") }));

const { AddressLocale } = await import("@/components/i18n/AddressLocale");
const { WikiLocaleSwitch } = await import("./WikiLocaleSwitch");

let root: Root;
let host: HTMLDivElement;
const find = <T extends Element>(selector: string): T => {
  const el = host.querySelector<T>(selector);
  if (!el) throw new Error(`no ${selector}`);
  return el;
};
const menu = (): HTMLDetailsElement => find("details");

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  useLocaleStore.setState({ locale: "sv", hydrated: true, chosenHere: false });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root.render(<AddressLocale locale="sv"><WikiLocaleSwitch /></AddressLocale>));
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
});

describe("the public pages' language menu", () => {
  it("has a real link to this page in every language, each named in itself, also while it is closed", () => {
    expect(menu().open).toBe(false);
    const links = [...host.querySelectorAll("a")].map((a) => [a.hreflang, a.lang, a.getAttribute("href"), a.textContent, a.dataset.prefetch]);
    expect(links).toEqual([
      ["sv", "sv", "/sv/wiki/nature?a=1", "Svenska", "false"],
      ["en", "en", "/wiki/nature?a=1", "English", "false"],
      ["es", "es", "/es/wiki/nature?a=1", "Español", "false"],
    ]);
    expect(links).toHaveLength(LOCALES.length);
  });

  it("tells a screen reader what it is and which language is on", () => {
    expect(find("summary").getAttribute("aria-label")).toBe("Språk: Svenska (SV)");
    expect([...host.querySelectorAll("[aria-current=true]")].map((a) => a.textContent)).toEqual(["Svenska"]);
  });

  it("records the choice and closes", () => {
    menu().open = true;
    act(() => find<HTMLAnchorElement>("a[hreflang=es]").click());
    expect(useLocaleStore.getState()).toMatchObject({ locale: "es", chosenHere: true });
    expect(document.cookie).toContain("aedelore-locale=es");
    expect(menu().open).toBe(false);
  });

  it("closes on Escape with the focus back on the button, on a press outside, and when the focus leaves", () => {
    menu().open = true;
    const link = find<HTMLAnchorElement>("a");
    act(() => link.focus());
    act(() => { link.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(menu().open).toBe(false);
    expect(document.activeElement).toBe(find("summary"));

    menu().open = true;
    act(() => { link.dispatchEvent(new Event("pointerdown", { bubbles: true })); });
    expect(menu().open).toBe(true);
    act(() => { document.body.dispatchEvent(new Event("pointerdown", { bubbles: true })); });
    expect(menu().open).toBe(false);

    menu().open = true;
    const after = document.body.appendChild(document.createElement("button"));
    act(() => link.focus());
    expect(menu().open).toBe(true);
    act(() => after.focus());
    expect(menu().open).toBe(false);
  });
});
