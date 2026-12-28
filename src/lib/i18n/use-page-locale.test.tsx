// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sv } from "./sv";
import type { ServedDictionary } from "./dictionary-holder";

// A reader on /sv/wiki/... picks Español: the page's address is /es/... at
// once, while the Spanish labels are on their way (or never come, after a 429).
// The labels stay Swedish meanwhile; the links and the language menu follow
// the address, or a reader who chose Spanish is sent to Swedish pages.

vi.mock("@/lib/i18n/dictionaries", () => ({ BUNDLED_DICTIONARIES: {} }));
vi.mock("next/link", () => ({
  default: ({ href, children, prefetch, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} data-prefetch={String(prefetch)} {...rest}>
      {children}
    </a>
  ),
  useLinkStatus: () => ({ pending: false }),
}));
const push = vi.fn<(href: string) => void>();
vi.mock("next/navigation", () => ({
  usePathname: () => "/es/wiki/nature/oak",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push, replace: vi.fn() }),
}));

const { registerDictionary } = await import("./dictionary-holder");
const { RequestLocaleProvider } = await import("./locale-context");
const { AddressLocale } = await import("@/components/i18n/AddressLocale");
const { useLocaleStore } = await import("@/stores/locale-store");
const { WikiBackLink } = await import("@/components/wiki/WikiBackLink");
const { WikiLocaleSwitch } = await import("@/components/wiki/WikiLocaleSwitch");
const { WikiNotFound } = await import("@/components/wiki/WikiNotFound");
const { WikiSearch } = await import("@/components/wiki/WikiSearch");

const served = (locale: "sv", texts: ServedDictionary["texts"]): ServedDictionary => ({ locale, version: "v1", texts, base: {} });

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  // The Spanish dictionary never arrives; the session check finds nobody signed in.
  vi.stubGlobal("fetch", (url: string) => (url.startsWith("/api/i18n/") ? new Promise<Response>(() => {}) : Promise.resolve(Response.json({}))));
  useLocaleStore.setState({ locale: "es", hydrated: true, chosenHere: true });
  registerDictionary(served("sv", sv));
  push.mockClear();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() =>
    root.render(
      <RequestLocaleProvider locale="sv">
        <AddressLocale locale="es">
          <WikiBackLink />
          <WikiLocaleSwitch />
          <WikiSearch />
          <WikiNotFound inBook />
        </AddressLocale>
      </RequestLocaleProvider>,
    ),
  );
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe("a public page's links while its language's labels load", () => {
  it("keep the labels in the language the page has, and go to the address's language", () => {
    expect(host.textContent).toContain(sv["wiki.notFoundTitle"]);
    const hrefs = [...host.querySelectorAll("a:not([hreflang])")].map((a) => a.getAttribute("href"));
    // The back link, then the not-found's way back to the book and to the wiki.
    expect(hrefs).toEqual(["/es", "/es/wiki/nature", "/es/wiki"]);
  });

  it("mark the address's language as the one on in the language menu", () => {
    expect([...host.querySelectorAll("[aria-current=true]")].map((a) => a.getAttribute("hreflang"))).toEqual(["es"]);
  });

  it("search in the address's language", () => {
    const input = host.querySelector<HTMLInputElement>("input[type=search]");
    if (!input) throw new Error("no search field");
    act(() => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      set?.call(input, "oak");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => {
      input.form?.requestSubmit();
    });
    expect(push).toHaveBeenCalledWith("/es/wiki/search?q=oak");
  });
});
