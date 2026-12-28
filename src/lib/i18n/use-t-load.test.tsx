// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sv } from "./sv";
import { en } from "./en";
import type { ServedDictionary } from "./dictionary-holder";

// As in the browser, which bundles no dictionary: the page brings its
// reader's, and a change to another language loads that one. Until it is
// here the labels stay in the language the page was rendered in; a load that
// fails is shown, once however many labels wait for it.

vi.mock("@/lib/i18n/dictionaries", () => ({ BUNDLED_DICTIONARIES: {} }));

const { registerDictionary } = await import("./dictionary-holder");
const { RequestLocaleProvider } = await import("./locale-context");
const { T } = await import("@/components/ui/t");
const { useLocaleStore } = await import("@/stores/locale-store");
const { useToastStore } = await import("@/stores/toast-store");

const served = (locale: "sv" | "en", texts: ServedDictionary["texts"]): ServedDictionary => ({ locale, version: "v1", texts, base: {} });

/** fetch's answers, one per call, in the order asked; each waits until the test lets it go. */
const answers: { url: string; answer: (res: Response) => void }[] = [];

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("fetch", (url: string) => new Promise<Response>((answer) => answers.push({ url, answer })));
  useLocaleStore.setState({ locale: "sv", hydrated: false, chosenHere: false });
  useToastStore.setState({ toasts: [] });
  registerDictionary(served("sv", sv));
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root.render(<RequestLocaleProvider locale="sv"><T k="wiki.next" /> <T k="wiki.previous" /></RequestLocaleProvider>));
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  answers.length = 0;
  vi.unstubAllGlobals();
});

describe("useT in the browser", () => {
  it("shows the page's language until the chosen one has loaded, then the chosen one", async () => {
    expect(host.textContent).toBe("Nästa Föregående");
    act(() => useLocaleStore.setState({ locale: "en", hydrated: true }));
    expect(host.textContent).toBe("Nästa Föregående");
    // One request, for both labels, with the version of the dictionaries the page has.
    expect(answers.map((a) => a.url)).toEqual(["/api/i18n/en?v=v1"]);
    await act(async () => answers[0].answer(Response.json(served("en", en))));
    expect(host.textContent).toBe("Next Previous");
    expect(useToastStore.getState().toasts).toEqual([]);
  });

  it("shows a load that fails, once, and stays in the page's language", async () => {
    const addToast = vi.spyOn(useToastStore.getState(), "addToast");
    act(() => useLocaleStore.setState({ locale: "es", hydrated: true }));
    expect(answers.map((a) => a.url)).toEqual(["/api/i18n/es?v=v1"]);
    await act(async () => answers[0].answer(Response.json({ error: "Internal server error", code: "internalError" }, { status: 500 })));
    expect(host.textContent).toBe("Nästa Föregående");
    expect(addToast.mock.calls).toEqual([[sv["apiError.internalError"], "error"]]);
    addToast.mockRestore();
  });

  it("refuses an answer in a shape it cannot read", async () => {
    act(() => useLocaleStore.setState({ locale: "es", hydrated: true }));
    await act(async () => answers[0].answer(Response.json({ locale: "es", texts: "none" })));
    expect(host.textContent).toBe("Nästa Föregående");
    expect(useToastStore.getState().toasts.map((t) => t.message)).toEqual([sv["error.requestFailed"]]);
  });
});
