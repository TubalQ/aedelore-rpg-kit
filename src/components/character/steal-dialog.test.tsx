// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLocaleStore } from "@/stores/locale-store";
import { translate } from "@/lib/i18n";
import { stealableItems } from "@/lib/character/steal-items";
import { CharacterDataSchema } from "@/lib/schemas/character";
import type { StealView } from "@/lib/db/queries/steal";
import { StealDialog } from "./steal-dialog";

// The bag names a pack row with an id by it, and the take sends
// that reference back as it is (the key aside), so the row that moves is the
// one the thief picked even when the target's pack changed order meanwhile.
// Every way out of the dialog with a bag open
// (the X, Escape, the backdrop, an unmount, the page going away) sends the
// close action once, which ends the try; with no bag open none does. A close
// while a roll is in flight waits for it, so an open that succeeds meanwhile
// is ended too. Opening the dialog never ends a bag by itself (it may be open
// in another tab), and a drag from the panel onto the backdrop is no close.

const ROPE_ID = "aaaaaaaaaaaa";
const TORCH_ID = "bbbbbbbbbbbb";
const pack = [{ name: "Torch", description: "", quantity: 1, id: TORCH_ID }, { name: "Rope", description: "", quantity: 1, id: ROPE_ID }];
const bagView: StealView = {
  state: { targetId: 2, opened: true, done: false, openedAt: "2026-12-12T12:00:00.000Z" },
  expired: false,
  canTry: true,
  companions: [{ id: 2, name: "Bram" }],
  bag: { targetId: 2, targetName: "Bram", items: stealableItems(CharacterDataSchema.parse({ inventory: pack }), pack), minutes: 5, msLeft: 5 * 60_000 },
  noticed: 0,
};
const pickView: StealView = { state: null, expired: false, canTry: true, companions: [{ id: 2, name: "Bram" }], bag: null, noticed: 0 };
/** The server's view once the bag's time ran out and nothing has written the spent try yet. */
const expiredView: StealView = { ...bagView, state: { targetId: 2, opened: true, done: true }, expired: true, canTry: false, bag: null };
const closedView: StealView = { ...bagView, state: { targetId: 2, opened: true, done: true }, canTry: false, bag: null };

let container: HTMLDivElement;
let root: Root;
let posts: unknown[];
let keepalives: boolean[];
let onClose: ReturnType<typeof vi.fn<() => void>>;

const tick = () => act(async () => new Promise((r) => setTimeout(r, 0)));

/** While set, an open roll's answer waits for it (a roll still in flight). */
let gate: Promise<void> | null;

/** What the server holds: GET answers it, an open roll opens the bag, a close ends the try. */
let served: StealView;
const OPENED = { step: "open", roll: { natural: 15, skill: 3, bonus: 0, total: 18, success: true }, targetName: "Bram" };

async function render(view: StealView): Promise<void> {
  served = view;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit): Promise<Response> => {
      let body: unknown = served;
      if (init?.method === "POST") {
        const sent: unknown = JSON.parse(String(init.body));
        posts.push(sent);
        keepalives.push(init.keepalive === true);
        const action = typeof sent === "object" && sent !== null && "action" in sent ? sent.action : null;
        if (action === "close") {
          served = closedView;
          body = { view: closedView };
        } else if (action === "open") {
          if (gate) await gate;
          served = bagView;
          body = { ...OPENED, view: bagView };
        }
      }
      return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    }),
  );
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <StealDialog characterId={1} flush={async () => true} onClose={onClose} />
      </QueryClientProvider>,
    ),
  );
  await tick();
}

/** The dialog with a bag the thief opened in it: the open roll, then nothing posted yet. */
async function renderOpened(): Promise<void> {
  await render(pickView);
  await act(async () => [...container.querySelectorAll("button")].find((b) => b.textContent === translate("steal.open", "en"))?.click());
  await tick();
  expect(container.textContent).toContain(translate("steal.bagOf", "en", { name: "Bram" }));
  posts = [];
  keepalives = [];
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useLocaleStore.setState({ locale: "en" });
  posts = [];
  keepalives = [];
  gate = null;
  onClose = vi.fn<() => void>();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  // The unmount's close is sent a tick later.
  await tick();
  container.remove();
  vi.unstubAllGlobals();
});

const takeButtonOf = (name: string): HTMLButtonElement | undefined =>
  [...container.querySelectorAll("li")].find((li) => li.textContent?.includes(name))?.querySelector("button") ?? undefined;
const closeButton = (): HTMLButtonElement | null => container.querySelector(`button[aria-label="${translate("common.close", "en")}"]`);
const backdrop = (): HTMLElement | null => container.querySelector<HTMLElement>("div.fixed");
const closes = (): number => posts.filter((p) => JSON.stringify(p) === JSON.stringify({ action: "close" })).length;
/** A press on an element: the pointer goes down on `down` and the click lands on `up`, as a browser does for a drag. */
const press = (up: Element | null, down: Element | null = up) =>
  act(async () => {
    down?.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    up?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
const openButton = (): HTMLButtonElement | undefined => [...container.querySelectorAll("button")].find((b) => b.textContent === translate("steal.open", "en"));
const actions = (): unknown[] => posts.map((p) => (typeof p === "object" && p !== null && "action" in p ? p.action : null));
const escape = () => act(async () => void document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));

describe("StealDialog", () => {
  it("takes a pack row by its id alone", async () => {
    await renderOpened();
    expect(takeButtonOf("Rope")?.textContent).toBe(translate("steal.take", "en"));
    await act(async () => takeButtonOf("Rope")?.click());
    await act(async () => takeButtonOf("Torch")?.click());
    expect(posts).toEqual([
      { action: "take", item: { kind: "inventory", rowId: ROPE_ID } },
      { action: "take", item: { kind: "inventory", rowId: TORCH_ID } },
    ]);
  });

  it("tells the thief that closing with the bag open spends the try", async () => {
    await renderOpened();
    expect(container.textContent).toContain(translate("steal.bagHint", "en"));
    expect(translate("steal.bagHint", "en")).toMatch(/close this window without taking anything, the try is spent/);
    expect(translate("steal.bagHint", "sv")).toMatch(/Stänger du fönstret utan att ta något är försöket också förbrukat/);
  });

  it("says how long the bag stays open, in both languages", async () => {
    await renderOpened();
    expect(container.textContent).toContain("The bag stays open for 5 minutes.");
    expect(translate("steal.bagTime", "sv", { minutes: 5 })).toBe("Väskan är öppen i 5 minuter.");
    expect(translate("steal.bagTimeOne", "en")).toBe("The bag stays open for 1 minute.");
    expect(translate("steal.bagTimeOne", "sv")).toBe("Väskan är öppen i 1 minut.");
  });

  it("says how much time is left when a bag opened earlier has clearly less than its whole time", async () => {
    await render({ ...bagView, bag: bagView.bag && { ...bagView.bag, msLeft: 30_000 } });
    expect(container.textContent).toContain("The bag stays open for 5 minutes.");
    expect(container.textContent).toContain("Less than a minute left.");
    await act(async () => root.unmount());
    root = createRoot(container);
    await render({ ...bagView, bag: bagView.bag && { ...bagView.bag, msLeft: 150_000 } });
    expect(container.textContent).toContain("About 3 minutes left.");
    expect(translate("steal.bagTimeLeft", "sv", { minutes: 3 })).toBe("Cirka 3 minuter kvar.");
    expect(translate("steal.bagTimeLeftOne", "sv")).toBe("Mindre än en minut kvar.");
  });

  it("says nothing of time left for a bag just opened", async () => {
    await render(bagView);
    expect(container.textContent).toContain("The bag stays open for 5 minutes.");
    expect(container.textContent).not.toContain("left.");
  });

  describe("when the bag's time runs out", () => {
    it("reads the view again, shows the try as spent and has the server write it, once", async () => {
      await render({ ...bagView, bag: bagView.bag && { ...bagView.bag, msLeft: 20 } });
      expect(container.textContent).toContain(translate("steal.bagOf", "en", { name: "Bram" }));
      served = expiredView;
      // The view is read again a little past the limit (500 ms).
      await act(async () => new Promise((r) => setTimeout(r, 800)));
      await tick();
      expect(container.textContent).not.toContain(translate("steal.bagOf", "en", { name: "Bram" }));
      expect(container.textContent).toContain(translate("steal.spent", "en"));
      expect(closes()).toBe(1);
      expect(keepalives).toEqual([false]);
      // The bag is spent: leaving the dialog sends nothing more.
      await act(async () => closeButton()?.click());
      await tick();
      expect(closes()).toBe(1);
    });

    it("a view that already says the bag expired gets one close, and shows the try as spent", async () => {
      await render(expiredView);
      await tick();
      expect(container.textContent).toContain(translate("steal.spent", "en"));
      expect(closes()).toBe(1);
    });

    it("a bag with time left sends nothing by itself", async () => {
      await render(bagView);
      await act(async () => new Promise((r) => setTimeout(r, 50)));
      expect(posts).toEqual([]);
    });
  });

  describe("with a bag open", () => {
    it("the X ends the try, then closes", async () => {
      await renderOpened();
      await act(async () => closeButton()?.click());
      await tick();
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(posts).toEqual([{ action: "close" }]);
      expect(keepalives).toEqual([false]);
    });

    it("Escape ends the try, then closes", async () => {
      await renderOpened();
      await escape();
      await tick();
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(closes()).toBe(1);
    });

    it("a click on the backdrop ends the try, and a click inside the dialog does not", async () => {
      await renderOpened();
      await press(container.querySelector("[role=dialog]"));
      await tick();
      expect(closes()).toBe(0);
      await press(backdrop());
      await tick();
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(closes()).toBe(1);
    });

    it("an unmount without a close (navigation away) ends the try, once", async () => {
      await renderOpened();
      await act(async () => closeButton()?.click());
      await tick();
      await act(async () => root.unmount());
      await tick();
      expect(closes()).toBe(1);
      root = createRoot(container);
      await renderOpened();
      await act(async () => root.unmount());
      await tick();
      expect(posts).toEqual([{ action: "close" }]);
      root = createRoot(container);
    });

    it("a drag from inside the dialog that ends on the backdrop does not close or end the try", async () => {
      await renderOpened();
      await press(backdrop(), container.querySelector("li span"));
      await tick();
      expect(onClose).not.toHaveBeenCalled();
      expect(posts).toEqual([]);
      expect(container.textContent).toContain(translate("steal.bagOf", "en", { name: "Bram" }));
    });

    it("a bag already open when the dialog first shows (another tab) stays open until this dialog closes", async () => {
      await render(bagView);
      await tick();
      expect(posts).toEqual([]);
      expect(container.textContent).toContain(translate("steal.bagOf", "en", { name: "Bram" }));
      await act(async () => closeButton()?.click());
      await tick();
      expect(posts).toEqual([{ action: "close" }]);
    });

    it("a close while the open roll is in flight ends the bag the roll opens", async () => {
      await render(pickView);
      let release = () => {};
      gate = new Promise<void>((r) => (release = r));
      await act(async () => openButton()?.click());
      await tick();
      expect(actions()).toEqual(["open"]);
      await act(async () => closeButton()?.click());
      expect(onClose).toHaveBeenCalledTimes(1);
      // The page unmounts the closed dialog before the roll answers.
      await act(async () => root.unmount());
      await tick();
      expect(actions()).toEqual(["open"]);
      await act(async () => release());
      await tick();
      await tick();
      expect(actions()).toEqual(["open", "close"]);
      expect(keepalives).toEqual([false, false]);
      root = createRoot(container);
    });

    it("Escape while the open roll is in flight ends the bag too, once", async () => {
      await render(pickView);
      let release = () => {};
      gate = new Promise<void>((r) => (release = r));
      await act(async () => openButton()?.click());
      await tick();
      await escape();
      await act(async () => release());
      await tick();
      await tick();
      expect(closes()).toBe(1);
      expect(actions()).toEqual(["open", "close"]);
    });

    it("the page going away ends the try with keepalive", async () => {
      await renderOpened();
      await act(async () => void window.dispatchEvent(new Event("pagehide")));
      await tick();
      expect(posts).toEqual([{ action: "close" }]);
      expect(keepalives).toEqual([true]);
    });

    it("a close during a take waits for the take", async () => {
      await renderOpened();
      await act(async () => {
        takeButtonOf("Rope")?.click();
        closeButton()?.click();
      });
      await tick();
      expect(actions()).toEqual(["take", "close"]);
    });
  });

  describe("with no bag open", () => {
    it("the X, Escape and the backdrop close without ending anything", async () => {
      await render(pickView);
      await act(async () => closeButton()?.click());
      await escape();
      await press(backdrop());
      await act(async () => void window.dispatchEvent(new Event("pagehide")));
      await act(async () => root.unmount());
      await tick();
      root = createRoot(container);
      expect(onClose).toHaveBeenCalledTimes(3);
      expect(posts).toEqual([]);
    });

    it("a spent try does not send it either", async () => {
      await render(closedView);
      await act(async () => closeButton()?.click());
      await tick();
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(posts).toEqual([]);
    });
  });
});
