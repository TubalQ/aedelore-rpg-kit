// @vitest-environment jsdom
import { publicPath } from "@/lib/i18n/public-path";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { translate } from "@/lib/i18n";
import { useLocaleStore } from "@/stores/locale-store";

// The wiki's own "not found" and the redirect of v1 addresses on the
// wiki index.

const { pathname, replace } = vi.hoisted(() => ({ pathname: { value: "/wiki" }, replace: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => pathname.value, useRouter: () => ({ replace }) }));
vi.mock("next/link", () => ({
  default: ({ href, children, prefetch: _prefetch, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  useLinkStatus: () => ({ pending: false }),
}));

const { WikiNotFound } = await import("./WikiNotFound");
const { LegacyHashRedirect } = await import("./LegacyHashRedirect");

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  replace.mockClear();
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  window.history.replaceState(null, "", "/");
});

const links = (): [string, string][] => [...container.querySelectorAll("a")].map((a) => [a.textContent ?? "", a.getAttribute("href") ?? ""]);

describe("WikiNotFound", () => {
  it("says the page is yet a mystery in the reader's language and leads back to the wiki", async () => {
    for (const locale of ["sv", "en"] as const) {
      useLocaleStore.setState({ locale });
      pathname.value = "/wiki/no-such-book";
      await act(async () => root.render(<WikiNotFound />));
      expect(container.querySelector("h1")?.textContent).toBe(translate("wiki.notFoundTitle", locale));
      expect(container.textContent).toContain(translate("wiki.notFoundText", locale));
      expect(links()).toEqual([[translate("wiki.backToWiki", locale), publicPath("/wiki", locale)]]);
    }
  });

  it("below a book that exists, also leads back to that book", async () => {
    useLocaleStore.setState({ locale: "en" });
    pathname.value = "/wiki/peoples/wiki";
    await act(async () => root.render(<WikiNotFound inBook />));
    expect(links()).toEqual([
      ["Back to the book", "/wiki/peoples"],
      ["Back to the wiki", "/wiki"],
    ]);
  });
});

describe("LegacyHashRedirect", () => {
  it("replaces a v1 address on the index with the v2 page, for any of the books", async () => {
    window.history.replaceState(null, "", "/wiki#peoples/smiths");
    await act(async () => root.render(<LegacyHashRedirect bookSlugs={["atlas", "peoples", "bestiary"]} />));
    expect(replace).toHaveBeenCalledWith("/wiki/peoples/smiths");
  });

  it("does nothing without a v1 address", async () => {
    for (const hash of ["", "#top", "#sessions"]) {
      window.history.replaceState(null, "", `/wiki${hash}`);
      await act(async () => root.render(<LegacyHashRedirect bookSlugs={["atlas", "bestiary"]} />));
    }
    expect(replace).not.toHaveBeenCalled();
    expect(container.innerHTML).toBe("");
  });
});
