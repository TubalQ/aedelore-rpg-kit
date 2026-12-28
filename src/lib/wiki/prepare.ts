import type { Locale } from "@/lib/schemas/preferences";
import { localizeWikiLinks } from "@/lib/i18n/public-path";
import { rewriteLegacyWikiLinks } from "@/lib/wiki/legacy-links";
import { sanitizeWikiFragment, serializeWikiFragment } from "@/lib/wiki/sanitize";
import { assignHeadingIds, SPOILER_SELECTOR, type TocItem } from "@/lib/wiki/headings";

// A wiki page's HTML as the reader gets it, made on the server only:
// sanitized, its headings anchored, its GM spoiler blocks built, and its
// links in the v2 form and the reader's language. The browser gets the
// finished HTML and no DOMPurify.

declare const prepared: unique symbol;
/** HTML that has been through prepareWikiHtml: safe to put in the page. */
export type PreparedWikiHtml = string & { readonly [prepared]: true };

const SPOILER_LABEL_FALLBACK = "Spoiler";

const HTML_NS = "http://www.w3.org/1999/xhtml";
/** The blocks a <details> can stand in for: they hold any text, as it can. */
const SPOILER_CONTAINERS = new Set(["DIV", "SECTION", "ASIDE", "BLOCKQUOTE"]);

/**
 * Whether a spoiler block can be built where it is. The HTML is checked as a
 * DOM and then parsed again by the browser: a <details> inside an <svg> or
 * a <math>, or in place of an element that holds only some elements (a table
 * row), is parsed into another tree than the one that was cleaned (its text
 * moves out of the SVG into the page, or out of the block). Such a block is
 * left as it is.
 */
function canBuildSpoiler(block: Element): boolean {
  return (
    block.namespaceURI === HTML_NS &&
    SPOILER_CONTAINERS.has(block.tagName) &&
    block.parentElement?.closest("svg, math") == null
  );
}

/**
 * A GM spoiler block (<div class="spoiler" data-label="...">) as the page
 * shows it. With its text, a <details> whose summary opens it (the lock in
 * the summary turns open by CSS, globals.css), so it works without
 * JavaScript and tells a screen reader whether it is open. Emptied for a
 * player (data-locked, lib/wiki/spoilers.ts), a closed block with the label
 * that cannot be opened.
 */
function buildSpoiler(block: Element): void {
  if (!canBuildSpoiler(block)) return;
  const doc = block.ownerDocument;
  const label = block.getAttribute("data-label") || SPOILER_LABEL_FALLBACK;

  if (block.hasAttribute("data-locked")) {
    const header = doc.createElement("div");
    header.className = "spoiler-header";
    header.textContent = `\u{1F512} ${label}`;
    block.classList.add("collapsed");
    block.append(header);
    return;
  }

  const details = doc.createElement("details");
  for (const attr of Array.from(block.attributes)) details.setAttribute(attr.name, attr.value);
  const summary = doc.createElement("summary");
  summary.className = "spoiler-header";
  const text = doc.createElement("span");
  const icon = doc.createElement("span");
  icon.className = "spoiler-icon";
  icon.setAttribute("aria-hidden", "true");
  text.append(icon, ` ${label}`);
  summary.append(text);
  const body = doc.createElement("div");
  body.className = "spoiler-body";
  body.append(...Array.from(block.childNodes));
  details.append(summary, body);
  block.replaceWith(details);
}

/**
 * The parts of a page (it is split around its game tables and a creature's
 * stat row) made ready to show, and the page's sections. The parts are
 * prepared together, so every anchor is unique on the whole page.
 */
export function prepareWikiHtml(parts: readonly string[], locale: Locale): { parts: PreparedWikiHtml[]; toc: TocItem[] } {
  const fragments = parts.map(sanitizeWikiFragment);
  const toc = assignHeadingIds(fragments);
  for (const fragment of fragments) {
    // Inner blocks first, so a block in a block is built before it is moved.
    for (const block of Array.from(fragment.querySelectorAll(SPOILER_SELECTOR)).reverse()) buildSpoiler(block);
  }
  return {
    parts: fragments.map((f) => localizeWikiLinks(rewriteLegacyWikiLinks(serializeWikiFragment(f)), locale) as PreparedWikiHtml),
    toc,
  };
}
