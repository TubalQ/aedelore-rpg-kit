// A wiki page's summary: the first sentences of the page's prose,
// derived every time the text is saved, for each language on its own
// (content -> summary, content_sv -> summary_sv). It is shown in the search
// results and the book's page grid, given by /api/wiki/search and read by the
// MCP. Nobody writes it by hand.
//
// Plain JavaScript on purpose, like shared-ops.mjs: the app's save paths
// (db/queries/wiki.ts) and the seed script (scripts/seed-wiki.mjs, plain node)
// run the same code. The types are in summary.d.mts.
//
// Every step is one regular expression or one literal replacement, so the
// database does exactly the same: public.wiki_plain_text and
// public.wiki_derive_summary (the newest drizzle/<nr>_wiki_summaries_*.sql, for
// the stored pages and for later data migrations that rewrite wiki text),
// held equal to this file by db/queries/wiki-summary-sql.db.test.ts.
//
// The page (sectionsOf):
// 1. Spoilers out: each element whose class list holds "spoiler" goes, whole,
//    with what is nested in it, as public.wiki_strip_spoilers (drizzle/0006,
//    the search vector's rule) cuts it; stripWikiSpoilers is that function in
//    JavaScript. A block that is never closed takes the rest of the page.
// 2. Tables out, cells and all (TABLE). A table from the game data is an
//    empty placeholder (<div data-game-table="...">, see game-tables.ts), so
//    it holds no text; a creature's stat row is not in the HTML at all.
// 3. Cut into sections at the headings (HEADING), which go, text and all: a
//    heading is a label, not a sentence. The part before the first heading is
//    a section too.
//
// A section's prose (proseOf), the text the summary prefers:
// 4. List items, quotes and definition lists out, text and all (LIST_ITEM,
//    QUOTE, DEFINITION): lists of rules, verses and read-aloud boxes are not
//    what a page is about.
// 5. The rest cut into lines at every tag that is not an inline one
//    (LINE_BREAK: paragraphs, <br>, <div>, <hr>, <img> ...), in page order.
// 6. A line's text is its plain text (step 9), or, when it starts with a
//    label (LABEL: before any text, a <strong> or <b> whose text ends with
//    ":", or that a ":" follows: "<strong>Habitat:</strong> Old graves"), the
//    plain text of the rest of the line, any ":" and spaces at its start
//    dropped (the value). A line is prose when its text ends a sentence
//    (PROSE_END: . ! ? or … and any closing quotes or brackets), does not
//    start with a list mark (LIST_MARK: "- ", "* ", "• ", "– ", "1. ",
//    "1) ") and, for a label's value, is at least WIKI_LABEL_PROSE_MIN
//    characters long. So a byline without a full stop, field lines
//    ("Habitat: Old graves", "Threat: Deadly."), era labels, numbered and
//    dashed list lines written as paragraphs and an image's paragraph are not
//    prose, and "<strong>Beliefs:</strong> The orcs believe ..." is the prose
//    "The orcs believe ...".
// 7. The text is the prose of the first section (in page order) that has
//    any: its prose lines' text, joined with one space. A later section's
//    sentences (the next heading's subject) never follow it. A page with no
//    prose in any section (only lists, tables, field lines) has all its lines
//    instead (linesOf: step 5 on every section, lists and quotes included,
//    each line's plain text, empty ones left out, in page order), a line that
//    does not end in punctuation (LINE_END: . ! ? … : ; , and any closing
//    quotes or brackets) with a full stop added, so "Strength: Melee
//    attacks<br>Dexterity: ..." reads "Strength: Melee attacks. Dexterity:
//    ...".
//
// Plain text (wikiPlainText), for a line or the whole page:
// 8. Inline tags (INLINE_TAG: a, b, strong, em, span, code ...) out with
//    nothing in their place, so "<strong>Amber</strong>, a city" keeps its
//    comma; every other tag (TAG) becomes a space, so words in two blocks
//    never glue together. Image alt text is not text of the page here.
// 9. Entities decoded (ENTITIES), each a literal replacement, &amp; last so
//    "&amp;lt;" stays the text "&lt;"; &nbsp; is a plain space, any other
//    entity stays as written. Whitespace (SPACE: tab, newline, vertical tab,
//    form feed, carriage return, space, no-break space) collapsed to one
//    space, and the one space at either end dropped.
//
// The length (deriveWikiSummary), counted in characters (code points, as
// Postgres counts):
// 10. No text: no summary (null). At most WIKI_SUMMARY_MAX: the whole text.
// 11. Otherwise the whole sentences that fit: the longest start of the first
//     WIKI_SUMMARY_MAX + 1 characters that ends in . ! or ? after a character
//     that is not a digit (so "skills 5." and "DC 3." are not sentence ends),
//     any closing quotes or brackets after it, and then a space; the space is
//     not kept (SENTENCES).
// 12. No sentence ends in time: the text up to the last space within the
//     first WIKI_SUMMARY_MAX characters (LAST_SPACE; the first
//     WIKI_SUMMARY_MAX - 1 characters when there is no space), spaces,
//     commas, semicolons, colons and dashes at its end dropped (CUT_TAIL),
//     and an ellipsis (…) after it.

/**
 * The longest summary: what the search results and the page grid show in two
 * lines, and about as long as the summaries the v1 import had.
 */
export const WIKI_SUMMARY_MAX = 300;

/**
 * The shortest label value that is prose (step 6): "Beliefs: The orcs believe
 * ..." is, "Habitat: Old graves" and "Regeneration: 1/round, ..." are not.
 */
export const WIKI_LABEL_PROSE_MIN = 200;

// \M in Postgres (the end of a word): a word character before, none after.
const WORD_END = "(?<=[\\p{L}\\p{N}_])(?![\\p{L}\\p{N}_])";
// public.wiki_strip_spoilers' open_re: an element of any tag whose class list
// holds "spoiler" (in any quotes, or none), the class matched without regard
// to case.
const SPOILER_OPEN = new RegExp(
  `<([a-z][a-z0-9-]*)${WORD_END}[^>]*?\\sclass\\s*=\\s*(?:"(?:[^"]*\\s)?spoiler(?:\\s[^"]*)?"|'(?:[^']*\\s)?spoiler(?:\\s[^']*)?'|spoiler(?=[\\s/>]))[^>]*>`,
  "giu",
);

const HEADING = /<h[1-6](?:\s[^>]*)?>(?:[^<]|<(?!\/h[1-6]\s*>))*<\/h[1-6]\s*>/i;
const TABLE = /<table(?:\s[^>]*)?>(?:[^<]|<(?!\/table\s*>))*<\/table\s*>/gi;
const LIST_ITEM = /<li(?:\s[^>]*)?>(?:[^<]|<(?!\/li\s*>))*<\/li\s*>/gi;
const QUOTE = /<blockquote(?:\s[^>]*)?>(?:[^<]|<(?!\/blockquote\s*>))*<\/blockquote\s*>/gi;
const DEFINITION = /<d[dt](?:\s[^>]*)?>(?:[^<]|<(?!\/d[dt]\s*>))*<\/d[dt]\s*>/gi;
const INLINE = "(?:a|abbr|b|code|del|em|i|ins|kbd|mark|s|small|span|strike|strong|sub|sup|u)";
const INLINE_TAG = new RegExp(`</?${INLINE}(?:\\s[^>]*)?>`, "gi");
const LINE_BREAK = new RegExp(`<(?!/?${INLINE}(?:\\s[^>]*)?>)[^>]*>`, "i");
const LABEL =
  /^(?:\s|&nbsp;|<(?!(?:strong|b)[\s>])[^>]*>)*<(?:strong|b)(?:\s[^>]*)?>(?:[^<]|<(?!\/(?:strong|b)\s*>))*(?::(?:\s|&nbsp;|<\/[^>]*>)*<\/(?:strong|b)\s*>|<\/(?:strong|b)\s*>(?:\s|&nbsp;)*:)/i;
const PROSE_END = /[.!?\u2026]["'\u201d\u2019)\u00bb]*$/u;
const VALUE_START = /^[: ]+/;
const LIST_MARK = /^(?:[-*\u2022\u2013]|[0-9]+[.)]) /u;
const LINE_END = /[.!?\u2026:;,]["'\u201d\u2019)\u00bb]*$/u;
const TAG = /<[^>]*>/g;
/** Each entity and its text, in the order they are replaced: &amp; last. */
const ENTITIES = Object.freeze([
  ["&nbsp;", " "],
  ["&lt;", "<"],
  ["&gt;", ">"],
  ["&quot;", '"'],
  ["&#39;", "'"],
  ["&#x27;", "'"],
  ["&apos;", "'"],
  ["&ndash;", "\u2013"],
  ["&mdash;", "\u2014"],
  ["&hellip;", "\u2026"],
  ["&lsquo;", "\u2018"],
  ["&rsquo;", "\u2019"],
  ["&ldquo;", "\u201c"],
  ["&rdquo;", "\u201d"],
  ["&aring;", "\u00e5"],
  ["&auml;", "\u00e4"],
  ["&ouml;", "\u00f6"],
  ["&Aring;", "\u00c5"],
  ["&Auml;", "\u00c4"],
  ["&Ouml;", "\u00d6"],
  ["&eacute;", "\u00e9"],
  ["&amp;", "&"],
]);
const SPACE = /[\t\n\v\f\r \u00a0]+/g;
const ENDS = /^ | $/g;
const SENTENCES = /^(.*[^0-9][.!?]["'\u201d\u2019)\u00bb]*) /su;
const LAST_SPACE = /^(.*) /su;
const CUT_TAIL = /[ ,;:\u2013\u2014-]+$/u;

/**
 * The HTML with each spoiler block cut out whole (a space in its place), as
 * public.wiki_strip_spoilers does it in the database. A block ends at its own
 * closing tag, elements of the same tag nested in it counted; one that is
 * never closed takes the rest of the page with it.
 *
 * @param {string} html
 * @returns {string}
 */
export function stripWikiSpoilers(html) {
  let kept = "";
  let pos = 0;
  for (;;) {
    SPOILER_OPEN.lastIndex = pos;
    const open = SPOILER_OPEN.exec(html);
    if (!open) return kept + html.slice(pos);
    kept += `${html.slice(pos, open.index)} `;
    // The block's own element's opening and closing tags, nested ones included.
    const tag = new RegExp(`</?${open[1].toLowerCase()}${WORD_END}[^>]*>`, "giu");
    tag.lastIndex = SPOILER_OPEN.lastIndex;
    let depth = 1;
    while (depth > 0) {
      const found = tag.exec(html);
      // Never closed: everything after the opening is the game master's.
      if (!found) return kept;
      depth += found[0][1] === "/" ? -1 : 1;
    }
    pos = tag.lastIndex;
  }
}

/**
 * A piece of HTML as plain text: steps 8 and 9 above (public.wiki_plain_text).
 *
 * @param {string} html
 * @returns {string}
 */
export function wikiPlainText(html) {
  let text = html.replace(INLINE_TAG, "").replace(TAG, " ");
  for (const [entity, char] of ENTITIES) text = text.replaceAll(entity, char);
  return text.replace(SPACE, " ").replace(ENDS, "");
}

/** Steps 1 to 3: the page's sections, without spoilers, tables and headings. */
const sectionsOf = (/** @type {string} */ html) => stripWikiSpoilers(html).replace(TABLE, " ").split(HEADING);

/** Step 6: a line's text, and whether it is prose. */
function lineText(/** @type {string} */ line) {
  const labelled = LABEL.test(line);
  const text = labelled ? wikiPlainText(line.replace(LABEL, "")).replace(VALUE_START, "") : wikiPlainText(line);
  const prose =
    PROSE_END.test(text) && !LIST_MARK.test(text) && (!labelled || Array.from(text).length >= WIKI_LABEL_PROSE_MIN);
  return { text, prose };
}

/** Steps 4 to 6: the text of a section's prose lines, in order, or "" for none. */
function proseOf(/** @type {string} */ section) {
  return section
    .replace(LIST_ITEM, " ")
    .replace(QUOTE, " ")
    .replace(DEFINITION, " ")
    .split(LINE_BREAK)
    .map(lineText)
    .filter((line) => line.prose)
    .map((line) => line.text)
    .join(" ");
}

/** Step 7's other way: every line of a section as plain text, each ending in punctuation, or "" for none. */
function linesOf(/** @type {string} */ section) {
  return section
    .split(LINE_BREAK)
    .map(wikiPlainText)
    .filter((text) => text !== "")
    .map((text) => (LINE_END.test(text) ? text : `${text}.`))
    .join(" ");
}

/**
 * A page's summary from its text in one language (steps 1 to 12 above), or
 * null when the text has none.
 *
 * @param {string | null | undefined} html
 * @returns {string | null}
 */
export function deriveWikiSummary(html) {
  if (html == null) return null;
  const sections = sectionsOf(html);
  const text =
    sections.map(proseOf).find((prose) => prose !== "") ??
    sections
      .map(linesOf)
      .filter((lines) => lines !== "")
      .join(" ");
  if (text === "") return null;
  const chars = Array.from(text);
  if (chars.length <= WIKI_SUMMARY_MAX) return text;
  const sentences = SENTENCES.exec(chars.slice(0, WIKI_SUMMARY_MAX + 1).join(""));
  if (sentences) return sentences[1];
  const cut = LAST_SPACE.exec(chars.slice(0, WIKI_SUMMARY_MAX).join(""))?.[1] ?? chars.slice(0, WIKI_SUMMARY_MAX - 1).join("");
  return `${cut.replace(CUT_TAIL, "")}\u2026`;
}
