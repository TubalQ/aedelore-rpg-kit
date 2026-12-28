// @vitest-environment jsdom
import { act } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { wikiBodyModel } from "@/lib/wiki/body";
import type { TocItem } from "@/lib/wiki/headings";
import type { Bestiary, Creature } from "@/lib/schemas/system-data";
import { TableOfContents } from "./TableOfContents";

// The contents are in the server's HTML: plain hash links to anchors
// the server gave the headings. With JavaScript a click scrolls there and puts
// the anchor in the address, and the sidebar marks the section in view.

const items: TocItem[] = [
  { id: "overview", text: "Overview", level: 2 },
  { id: "señor-café", text: "Señor Café", level: 3 },
];

const links = (html: string): { href: string | null; text: string | null }[] => {
  const host = document.createElement("div");
  host.innerHTML = html;
  return Array.from(host.querySelectorAll("a")).map((a) => ({ href: a.getAttribute("href"), text: a.textContent }));
};

describe("TableOfContents on the server", () => {
  it("renders the sections as hash links in its HTML, in both forms", () => {
    for (const variant of ["sidebar", "inline"] as const) {
      expect(links(renderToStaticMarkup(<TableOfContents items={items} variant={variant} />))).toEqual([
        { href: "#overview", text: "Overview" },
        { href: "#señor-café", text: "Señor Café" },
      ]);
    }
  });

  it("lists the headings of every part of a page split around its stat row, and nothing below two sections", () => {
    const { toc } = wikiBodyModel("<h2>Overview</h2><p>Threat Level: Low</p><h3>Description</h3><h3>Behavior</h3>", {
      contentLang: "en",
      locale: "en",
      // Only the anchor is read here, not the creature.
      creature: { creature: {} as Creature, data: { wiki: { book: "bestiary", after: "Threat Level", afterSv: "Hotnivå" } } as Bestiary },
    });
    expect(links(renderToStaticMarkup(<TableOfContents items={toc} />)).map((l) => l.text)).toEqual(["Overview", "Description", "Behavior"]);
    expect(renderToStaticMarkup(<TableOfContents items={items.slice(0, 1)} />)).toBe("");
  });

  it("names the sidebar's navigation by its title", () => {
    const host = document.createElement("div");
    host.innerHTML = renderToStaticMarkup(<TableOfContents items={items} />);
    const nav = host.querySelector("nav");
    const title = host.querySelector(`#${nav?.getAttribute("aria-labelledby")}`);
    expect(title?.textContent).toBeTruthy();
  });

  it("marks the sidebar so CSS can hide it while a book's spoiler notice is closed", () => {
    expect(renderToStaticMarkup(<TableOfContents items={items} />)).toContain("wiki-toc-sidebar");
  });
});

describe("TableOfContents in the browser", () => {
  let root: Root;
  let host: HTMLDivElement;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);
      return 0;
    });
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    const content = document.createElement("div");
    content.className = "wiki-content";
    content.innerHTML = '<h2 id="overview">Overview</h2><h3 id="señor-café">Señor Café</h3>';
    host = document.createElement("div");
    document.body.append(content, host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    document.body.replaceChildren();
    vi.unstubAllGlobals();
  });

  it("scrolls to the section and puts its anchor in the address", () => {
    const scrolled: string[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this.id);
    };
    const replace = vi.spyOn(window.history, "replaceState");
    act(() => root.render(<TableOfContents items={items} />));
    const link = host.querySelector<HTMLAnchorElement>('a[data-toc-id="señor-café"]');
    const click = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
    act(() => {
      link?.dispatchEvent(click);
    });
    expect(click.defaultPrevented).toBe(true);
    expect(scrolled).toEqual(["señor-café"]);
    expect(replace).toHaveBeenCalledWith(null, "", `#${encodeURIComponent("señor-café")}`);
    expect(decodeURIComponent(window.location.hash)).toBe("#señor-café");
    expect(link?.getAttribute("aria-current")).toBe("location");
    expect(document.activeElement).toBe(document.getElementById("señor-café"));
    expect(document.activeElement?.getAttribute("tabindex")).toBe("-1");
  });

  it("leaves a click with a modifier to the browser (a new tab)", () => {
    act(() => root.render(<TableOfContents items={items} />));
    const click = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ctrlKey: true });
    act(() => {
      host.querySelector("a")?.dispatchEvent(click);
    });
    expect(click.defaultPrevented).toBe(false);
  });

  /** Places the two headings and the page's scroll as the browser would. */
  function layout(tops: { overview: number; cafe: number }, scrollY: number, scrollHeight: number): void {
    const top = (id: string, y: number): void => {
      (document.getElementById(id) as HTMLElement).getBoundingClientRect = () => ({ top: y }) as DOMRect;
    };
    top("overview", tops.overview);
    top("señor-café", tops.cafe);
    Object.defineProperty(window, "scrollY", { configurable: true, value: scrollY });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 800 });
    Object.defineProperty(document.documentElement, "scrollHeight", { configurable: true, value: scrollHeight });
  }
  const marked = (): (string | null)[] => Array.from(host.querySelectorAll("a[aria-current]")).map((a) => a.textContent);
  const scroll = (): void => {
    act(() => {
      window.dispatchEvent(new Event("scroll"));
    });
  };

  it("marks the section in view in the sidebar", () => {
    layout({ overview: 50, cafe: 600 }, 100, 3000);
    act(() => root.render(<TableOfContents items={items} />));
    scroll();
    expect(marked()).toEqual(["Overview"]);
    layout({ overview: -400, cafe: 90 }, 600, 3000);
    scroll();
    expect(marked()).toEqual(["Señor Café"]);
  });

  it("marks the last section at the end of a page too short for it to reach the top", () => {
    layout({ overview: -200, cafe: 380 }, 1200, 2000);
    act(() => root.render(<TableOfContents items={items} />));
    scroll();
    expect(marked()).toEqual(["Señor Café"]);
  });

  it("keeps a clicked section marked while the page scrolls there, until the reader scrolls by hand", () => {
    Element.prototype.scrollIntoView = () => {};
    layout({ overview: 50, cafe: 600 }, 0, 3000);
    act(() => root.render(<TableOfContents items={items} />));
    act(() => {
      host.querySelector<HTMLAnchorElement>('a[data-toc-id="señor-café"]')?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));
    });
    scroll();
    expect(marked()).toEqual(["Señor Café"]);
    act(() => {
      window.dispatchEvent(new Event("wheel"));
    });
    scroll();
    expect(marked()).toEqual(["Overview"]);
  });

  /** A click on the second section's link in the sidebar, with the page still at the first. */
  const clickCafe = (): void => {
    Element.prototype.scrollIntoView = () => {};
    layout({ overview: 50, cafe: 600 }, 0, 3000);
    act(() => root.render(<TableOfContents items={items} />));
    act(() => {
      host.querySelector<HTMLAnchorElement>('a[data-toc-id="señor-café"]')?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));
    });
    expect(marked()).toEqual(["Señor Café"]);
  };

  it.each(["pointerdown", "hashchange"])("marks by position again after a %s: the scrollbar, autoscroll or a link in the text", (type) => {
    clickCafe();
    act(() => {
      window.dispatchEvent(new Event(type));
    });
    scroll();
    expect(marked()).toEqual(["Overview"]);
  });

  it("marks by position again once the scroll to the clicked section has ended", () => {
    // Only the timers: the frames stay as stubbed above, run at once.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      clickCafe();
      // The smooth scroll: a scroll event each frame keeps the mark.
      for (let i = 0; i < 5; i += 1) {
        act(() => {
          vi.advanceTimersByTime(16);
        });
        scroll();
        expect(marked()).toEqual(["Señor Café"]);
      }
      // It ended: the mark stays until the page scrolls again, by any means.
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(marked()).toEqual(["Señor Café"]);
      scroll();
      expect(marked()).toEqual(["Overview"]);
    } finally {
      vi.useRealTimers();
    }
  });
});
