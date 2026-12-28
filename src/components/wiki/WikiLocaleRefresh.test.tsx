// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const router = { refresh: vi.fn(), replace: vi.fn() };
let pathname = "/wiki/nature";
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => pathname }));

const { useLocaleStore } = await import("@/stores/locale-store");
const { WikiLocaleRefresh } = await import("./WikiLocaleRefresh");

// A public page stays in the language of its address: a reader who chose
// Swedish is sent to the Swedish address, and a view in another language than
// the address's is rendered again, once.

let root: Root;

function show(path: string, served: "sv" | "en" | "es"): void {
  pathname = path;
  act(() => root.render(<WikiLocaleRefresh served={served} />));
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  router.refresh.mockClear();
  router.replace.mockClear();
  useLocaleStore.setState({ locale: "en", hydrated: true, chosenHere: false });
  const host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
});

describe("WikiLocaleRefresh", () => {
  it("sends a reader to the Swedish address once Swedish is known to be chosen", () => {
    useLocaleStore.setState({ locale: "sv", hydrated: false, chosenHere: true });
    show("/wiki/nature", "en");
    expect(router.replace).not.toHaveBeenCalled();
    act(() => useLocaleStore.setState({ hydrated: true }));
    expect(router.replace.mock.calls).toEqual([["/sv/wiki/nature"]]);
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("sends a reader who chose Spanish to the Spanish address, and not away from a Swedish one", () => {
    useLocaleStore.setState({ locale: "es", chosenHere: true });
    show("/sv/wiki/nature", "sv");
    expect(router.replace).not.toHaveBeenCalled();
    show("/wiki/nature", "en");
    expect(router.replace.mock.calls).toEqual([["/es/wiki/nature"]]);
  });

  it("leaves a Swedish address Swedish for a reader who chose English, and a visitor without a choice where they are", () => {
    useLocaleStore.setState({ locale: "en", chosenHere: true });
    show("/sv/wiki/nature", "sv");
    useLocaleStore.setState({ locale: "sv", chosenHere: false });
    show("/wiki/nature", "en");
    expect(router.replace).not.toHaveBeenCalled();
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("renders a view in the wrong language again, once per address", () => {
    show("/sv/wiki/nature", "en");
    show("/sv/wiki/nature", "en");
    expect(router.refresh).toHaveBeenCalledTimes(1);
    show("/sv/wiki/nature", "sv");
    show("/wiki/nature", "sv");
    expect(router.refresh).toHaveBeenCalledTimes(2);
  });
});
