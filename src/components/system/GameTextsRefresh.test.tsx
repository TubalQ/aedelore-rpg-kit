// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getSystem, setSystem } from "@/systems/runtime";
import { tRace, useT } from "@/lib/i18n";
import { memo } from "react";

const router = { refresh: vi.fn() };
let pathname = "/characters";
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => pathname }));

const { useLocaleStore } = await import("@/stores/locale-store");
const { GameTextsRefresh } = await import("./GameTextsRefresh");
const { SystemProvider } = await import("./SystemProvider");

// The root layout sends the game's texts in the request's language only and
// stays mounted: a reader who changes to a further language, or follows a link
// into one, gets them by one more render of the page.

const original = getSystem();
let root: Root;
let host: HTMLDivElement;

/** Memoized without props: only a change of context renders it again. */
const Race = memo(function Race() {
  const { locale } = useT();
  return <p>{tRace("Dwarf", locale)}</p>;
});

function show(path: string, served: "sv" | "en" | "es", es?: Record<string, string>): void {
  pathname = path;
  const texts = es ? { races: { es } } : {};
  act(() =>
    root.render(
      <SystemProvider system={{ ...original, texts }}>
        <GameTextsRefresh served={served} />
        <Race />
      </SystemProvider>,
    ),
  );
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  router.refresh.mockClear();
  setSystem(original);
  useLocaleStore.setState({ locale: "en", hydrated: true });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  setSystem(original);
  useLocaleStore.setState({ locale: "en" });
});

describe("GameTextsRefresh", () => {
  it("asks once for a language the page was not sent with, and the texts show when they come", () => {
    show("/characters", "en");
    expect(router.refresh).not.toHaveBeenCalled();
    act(() => useLocaleStore.setState({ locale: "es" }));
    expect(router.refresh).toHaveBeenCalledTimes(1);
    expect(host.textContent).toBe("Dwarf");
    show("/characters", "es", { Dwarf: "Enano" });
    expect(host.textContent).toBe("Enano");
    expect(router.refresh).toHaveBeenCalledTimes(1);

    // Back to English and to Spanish again: the texts are here.
    act(() => useLocaleStore.setState({ locale: "en" }));
    expect(host.textContent).toBe("Dwarf");
    show("/characters", "en");
    act(() => useLocaleStore.setState({ locale: "es" }));
    expect(host.textContent).toBe("Enano");
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("follows the address on a public page, whatever the reader has chosen", () => {
    show("/es/wiki/nature", "en");
    expect(router.refresh).toHaveBeenCalledTimes(1);
    useLocaleStore.setState({ locale: "es" });
    show("/wiki/nature", "en");
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("never asks for Swedish or English, which are in the data, nor before the choice is known", () => {
    useLocaleStore.setState({ locale: "es", hydrated: false });
    show("/characters", "en");
    act(() => useLocaleStore.setState({ locale: "sv", hydrated: true }));
    expect(router.refresh).not.toHaveBeenCalled();
  });
});
