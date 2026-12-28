// The sections of a wiki page: its h2 and h3 headings get their anchors on the
// server, so a link to /wiki/<book>/<page>#<section> lands on the section when
// the page loads, and the table of contents is in the page's HTML.
//
// An anchor is the heading's text, lower case, with its letters and digits
// (any script: "Åsa och Örn" -> "åsa-och-örn", "Señor Café" -> "señor-café")
// and a hyphen for each run of spaces. The browser used to make the anchors
// and kept only a-z, 0-9 and å ä ö ü; a heading written with those keeps the
// anchor it had, so links shared before still land.

/** A section in the table of contents. */
export interface TocItem {
  id: string;
  text: string;
  level: 2 | 3;
}

/** The contents are shown from this many sections. */
export const TOC_MIN_ITEMS = 2;

/** A GM spoiler block in a page's HTML (the editor's block, wiki-extensions.ts). */
export const SPOILER_SELECTOR = ".spoiler";

/** The attribute on a table of contents link that names its section's anchor. */
export const TOC_ID_ATTR = "data-toc-id";

/** The anchor for a heading's text ("" when it has no letter or digit). */
export function headingSlug(text: string): string {
  return text
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

const headingText = (h: Element): string => (h.textContent ?? "").replace(/\s+/g, " ").trim();
const inSpoiler = (el: Element): boolean => el.closest(SPOILER_SELECTOR) !== null;

/**
 * Gives every h2 and h3 with text in the parts of a page an anchor, and
 * returns the sections in order. An id the page already holds wins, and an
 * anchor is never one another element of the page has: a second "Notes"
 * becomes "notes-2", and a heading with no letter or digit "section-<n>" (its
 * place among the sections).
 *
 * Headings inside a GM spoiler block are left as they are and not listed:
 * the block is emptied for players (lib/wiki/spoilers.ts) and closed for the
 * admin, and leaving it out keeps every anchor the same for both. For the
 * same reason the ids inside a block are not counted as taken.
 */
export function assignHeadingIds(parts: readonly ParentNode[]): TocItem[] {
  const taken = new Set(
    parts.flatMap((p) => Array.from(p.querySelectorAll("[id]")).filter((el) => el.id && !inSpoiler(el)).map((el) => el.id)),
  );
  const headings = parts
    .flatMap((p) => Array.from(p.querySelectorAll("h2, h3")))
    .filter((h) => headingText(h) && !inSpoiler(h));

  return headings.map((h, i): TocItem => {
    const text = headingText(h);
    if (!h.id) {
      const base = headingSlug(text) || `section-${i + 1}`;
      let id = base;
      for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
      h.id = id;
      taken.add(id);
    }
    return { id: h.id, text, level: h.tagName === "H2" ? 2 : 3 };
  });
}
