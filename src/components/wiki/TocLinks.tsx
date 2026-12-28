"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { TOC_ID_ATTR } from "@/lib/wiki/headings";

interface TocLinksProps {
  /** The anchors the links inside point to, in order. */
  ids: readonly string[];
  /** Mark the link of the section being read (aria-current), for the sidebar. */
  highlight?: boolean;
  /** The server-rendered list, with links <a href="#id" data-toc-id="id">. */
  children: ReactNode;
}

const ACTIVE = "location";
const LINK = `a[${TOC_ID_ATTR}]`;
/** A heading counts as reached once its top is this far down the window, under the sticky header. */
const ACTIVE_LINE = 120;
/** A clicked section's scroll has ended once the page has not scrolled for this long. */
const SETTLED_MS = 200;
/**
 * The reader takes over: a wheel, a touch, a key, a press on the scrollbar or
 * the page (a drag, autoscroll), or a link in the text to another section.
 */
const HAND = ["wheel", "touchstart", "keydown", "pointerdown", "hashchange"] as const;

/**
 * The table of contents' links with JavaScript: a click scrolls smoothly to
 * the section (unless the reader asks for less motion) and puts its anchor in
 * the address, so the section can be shared, and moves the focus to the
 * section; the sidebar marks the section in view. Without JavaScript the
 * links are plain hash links.
 */
export function TocLinks({ ids, highlight = false, children }: TocLinksProps) {
  const ref = useRef<HTMLDivElement>(null);
  const idsKey = ids.join("\n");

  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    const links = Array.from(box.querySelectorAll<HTMLAnchorElement>(LINK));
    const mark = (id: string): void => {
      if (!highlight) return;
      for (const a of links) {
        if (a.getAttribute(TOC_ID_ATTR) === id) a.setAttribute("aria-current", ACTIVE);
        else a.removeAttribute("aria-current");
      }
    };

    function onClick(e: MouseEvent): void {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>(LINK) : null;
      const id = link?.getAttribute(TOC_ID_ATTR);
      const target = id ? document.getElementById(id) : null;
      if (!id || !target) return;
      e.preventDefault();
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      target.scrollIntoView({ behavior: reduce ? "auto" : "smooth" });
      // As the browser's own jump does: the next Tab and a screen reader go on
      // from the section, not from the link (no focus ring, globals.css).
      if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
      target.focus({ preventScroll: true });
      // The router keeps the address it is given (Next.js follows
      // history.replaceState), so a refresh keeps the anchor.
      window.history.replaceState(null, "", `#${encodeURIComponent(id)}`);
      pin(id);
    }
    box.addEventListener("click", onClick);

    // The section in view: the last heading above a line under the header,
    // or the last one once the page is scrolled to its end (a short page's
    // last heading never reaches the line). A clicked section stays marked
    // while the page scrolls there, so the smooth scroll does not mark the
    // sections it passes, nor the one before a short last section. Once that
    // scroll has ended, or the reader takes over (HAND), the next scroll
    // marks by position again, however the page is scrolled.
    let pinned: string | null = null;
    let settled: ReturnType<typeof setTimeout> | null = null;
    let frame = 0;
    const headings = (): HTMLElement[] =>
      idsKey.split("\n").map((id) => document.getElementById(id)).filter((h): h is HTMLElement => h !== null);
    function update(): void {
      frame = 0;
      if (pinned) return mark(pinned);
      const list = headings();
      if (!list.length) return;
      const atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      if (atEnd) return mark(list[list.length - 1].id);
      let current = list[0];
      for (const h of list) if (h.getBoundingClientRect().top <= ACTIVE_LINE) current = h;
      mark(current.id);
    }
    const unpin = (): void => {
      pinned = null;
      if (settled) clearTimeout(settled);
      settled = null;
    };
    /** The clicked section's scroll goes on: it ends SETTLED_MS after its last scroll event. */
    const awaitSettle = (): void => {
      if (settled) clearTimeout(settled);
      settled = setTimeout(unpin, SETTLED_MS);
    };
    const onScroll = (): void => {
      if (pinned) awaitSettle();
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    const pin = (id: string): void => {
      pinned = id;
      mark(id);
      // Also when the page does not move (the section is in place already).
      awaitSettle();
    };
    if (highlight) {
      window.addEventListener("scroll", onScroll, { passive: true });
      for (const type of HAND) window.addEventListener(type, unpin, { passive: true });
      update();
    }

    return () => {
      box.removeEventListener("click", onClick);
      if (highlight) {
        window.removeEventListener("scroll", onScroll);
        for (const type of HAND) window.removeEventListener(type, unpin);
      }
      if (frame) window.cancelAnimationFrame(frame);
      unpin();
    };
  }, [idsKey, highlight]);

  return (
    <div ref={ref} className="contents">
      {children}
    </div>
  );
}
