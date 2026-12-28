// @vitest-environment jsdom
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { T } from "@/components/ui/t";
import { useLocaleStore } from "@/stores/locale-store";
import { GameTextsContext, RequestLocaleProvider } from "./locale-context";
import { useT } from "./index";
import type { GameTexts } from "./game-texts";

// Before the store has read this browser's choice, the labels follow the
// language the server rendered in, so the first render matches the server's;
// after that the store decides. Without a provider (tests) the store decides.

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useLocaleStore.setState({ locale: "en", hydrated: false, chosenHere: false });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
});

describe("useT", () => {
  it("speaks the server's language before hydration, and the store's after", () => {
    act(() => root.render(<RequestLocaleProvider locale="sv"><T k="wiki.next" /></RequestLocaleProvider>));
    expect(host.textContent).toBe("Nästa");
    act(() => useLocaleStore.setState({ locale: "en", hydrated: true }));
    expect(host.textContent).toBe("Next");
  });

  it("follows the store without a provider, hydrated or not", () => {
    act(() => useLocaleStore.setState({ locale: "sv" }));
    act(() => root.render(<T k="wiki.next" />));
    expect(host.textContent).toBe("Nästa");
  });

  it("hands out the same t across renders until the language or the game's texts change", () => {
    const ts: unknown[] = [];
    function Probe({ n }: { n: number }) {
      const { t } = useT();
      useEffect(() => {
        ts.push(t);
      }, [t]);
      return <span>{n}</span>;
    }
    const texts: GameTexts = {};
    const render = (n: number, gameTexts: GameTexts) =>
      act(() => root.render(<GameTextsContext value={gameTexts}><Probe n={n} /></GameTextsContext>));
    render(1, texts);
    render(2, texts);
    render(3, texts);
    expect(ts).toHaveLength(1);
    act(() => useLocaleStore.setState({ locale: "sv" }));
    expect(ts).toHaveLength(2);
    render(4, {});
    expect(ts).toHaveLength(3);
  });
});
