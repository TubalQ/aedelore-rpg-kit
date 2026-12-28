// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { translate } from "@/lib/i18n";
import { useLocaleStore } from "@/stores/locale-store";
import { GM_NOTICE_COOKIE, GM_NOTICE_READ_ON } from "@/lib/wiki/gm-notice";
import { GmNotice } from "./GmNotice";

// A book written for the game master shows a spoiler notice before its text.
// The text is in the page from the start (one click away without JavaScript),
// and reading on is remembered for that book only.

let container: HTMLDivElement;
let root: Root;

const clearCookies = (): void => {
  for (const path of ["/wiki/adventures", "/wiki/lore"]) {
    document.cookie = `${GM_NOTICE_COOKIE}=; Path=${path}; Expires=Thu, 01 Jan 1970 00:00:00 GMT`;
  }
};

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  useLocaleStore.setState({ locale: "sv" });
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  clearCookies();
  window.history.replaceState(null, "", "/");
});

const details = (): HTMLDetailsElement => {
  const el = container.querySelector("details");
  if (!el) throw new Error("no details");
  return el;
};

describe("GmNotice", () => {
  it("is rendered by the server with the text closed behind the notice, and the text in the page", () => {
    const html = renderToString(
      <GmNotice bookSlug="adventures" readOn={false}>
        <p>The secret of the chosen one.</p>
      </GmNotice>,
    );
    expect(html).toMatch(/^<details data-gm-gate=""/);
    expect(html).not.toMatch(/<details[^>]*\sopen/);
    expect(html).toContain("<summary");
    expect(html).toContain(translate("wiki.gmNoticeTitle", "en"));
    expect(html).toContain(translate("wiki.gmNoticeContinue", "en"));
    expect(html).toContain("The secret of the chosen one.");
  });

  it("is rendered open for a reader who has read on in the book before", () => {
    const html = renderToString(
      <GmNotice bookSlug="adventures" readOn>
        <p>Text</p>
      </GmNotice>,
    );
    expect(html).toMatch(/^<details[^>]*\sopen=""/);
  });

  it("shows the notice in the reader's language", async () => {
    for (const locale of ["sv", "en"] as const) {
      useLocaleStore.setState({ locale });
      await act(async () => root.render(<GmNotice bookSlug="adventures" readOn={false}><p>Text</p></GmNotice>));
      const summary = container.querySelector("summary");
      expect(summary?.textContent).toContain(translate("wiki.gmNoticeTitle", locale));
      expect(summary?.textContent).toContain(translate("wiki.gmNoticeText", locale));
      expect(summary?.textContent).toContain(translate("wiki.gmNoticeContinue", locale));
    }
    expect(translate("wiki.gmNoticeTitle", "sv")).toBe("För spelledare: spoilers");
    expect(translate("wiki.gmNoticeTitle", "en")).toBe("For game masters: spoilers");
  });

  it("remembers reading on for this book only, once the reader opens the text", async () => {
    window.history.replaceState(null, "", "/wiki/adventures/session-1");
    await act(async () => root.render(<GmNotice bookSlug="adventures" readOn={false}><p>Text</p></GmNotice>));
    expect(document.cookie).not.toContain(GM_NOTICE_COOKIE);

    await act(async () => {
      details().open = true;
      details().dispatchEvent(new Event("toggle"));
    });
    expect(document.cookie).toContain(`${GM_NOTICE_COOKIE}=${GM_NOTICE_READ_ON}`);

    // The cookie's path is the book's: another book does not get it.
    window.history.replaceState(null, "", "/wiki/lore/session-1");
    expect(document.cookie).not.toContain(GM_NOTICE_COOKIE);
    window.history.replaceState(null, "", "/wiki/adventures");
    expect(document.cookie).toContain(GM_NOTICE_COOKIE);
  });
});
