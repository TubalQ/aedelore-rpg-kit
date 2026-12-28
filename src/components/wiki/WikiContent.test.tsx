// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { prepareWikiHtml } from "@/lib/wiki/prepare";
import { WikiContent } from "./WikiContent";

// A bestiary page is rendered in two halves around the creature's stats. Only
// the first half opens with the larger lead-in paragraph.

const css = readFileSync(join(process.cwd(), "src", "app", "globals.css"), "utf8");
const leadIn = /[^{}]*> p:first-of-type\s*\{[^}]*\}/.exec(css)?.[0];

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const style = document.createElement("style");
  style.textContent = leadIn ?? "";
  document.head.appendChild(style);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  document.head.innerHTML = "";
  document.body.innerHTML = "";
});

describe("WikiContent", () => {
  it("gives the lead-in size to the first paragraph of the page, not of its second half", () => {
    expect(leadIn).toBeDefined();
    const { parts: [before, after] } = prepareWikiHtml(["<p>Opening.</p><p>Threat Level: Low</p>", "<p>Below the stats.</p>"], "en");
    act(() =>
      root.render(
        <>
          <WikiContent html={before} />
          <WikiContent html={after} continued />
        </>,
      ),
    );
    const [first, second] = Array.from(host.querySelectorAll(".wiki-content > p:first-of-type"));
    const leadSize = getComputedStyle(first).fontSize;
    expect(leadSize).toBe(`${1.24 * 16}px`);
    expect(getComputedStyle(second).fontSize).not.toBe(leadSize);
  });
});
