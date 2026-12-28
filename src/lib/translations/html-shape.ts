// Whether a translated text has the English page's HTML: the same tags with
// the same attributes (class="spoiler", href, src, data-game-table ...), only
// the words in another language. The import refuses a text that does not, so a
// translation can never bring a link, a picture or markup of its own, and what
// the English hides from the players (its spoiler blocks) the translation
// hides too, in the page, the summary and the search alike.
//
// Words change places between languages, and the inline tags around them
// (a link, bold) follow: within one block their order is free. Every other
// tag, and any tag with class "spoiler", stands where the English one does,
// with text before it exactly where the English has text, so no text slips
// out of its block.

const INLINE = new Set(["a", "abbr", "b", "br", "cite", "code", "del", "em", "i", "img", "ins", "kbd", "mark", "q", "s", "small", "span", "strike", "strong", "sub", "sup", "u"]);
const VOID = new Set(["br", "img"]);
/** Attributes that are words for the reader: they may differ, but not come or go. */
const WORDS = new Set(["alt", "title", "aria-label"]);

const TOKEN = /<!--[\s\S]*?-->|<\/?[a-zA-Z](?:"[^"]*"|'[^']*'|[^"'>])*>/g;
/**
 * A tag a browser reads as TOKEN does: attributes in whole quotes, none on a
 * closing tag. `</p "><a href=x>">` is one token here and two tags in a
 * browser. No < or > in a value either: the spoiler rule (wiki_strip_spoilers)
 * would end a tag there.
 */
const CLEAN_TAG = /^<(?:\/[a-zA-Z][a-zA-Z0-9-]*\s*|[a-zA-Z][a-zA-Z0-9-]*(?:\s+[^\s=/"'<>]+(?:\s*=\s*(?:"[^"<>]*"|'[^'<>]*'|[^\s"'<>=`]+))?)*\s*\/?)>$/;
/** What a browser reads as the start of a tag or a comment. */
const TAG_START = /<[a-zA-Z/!?]/;
const ATTRIBUTE = /([^\s=/"'<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;

interface Tag {
  /** The tag as it is compared: its name and its attributes in a fixed order. */
  readonly key: string;
  readonly name: string;
  readonly inline: boolean;
  readonly opens: boolean;
  readonly spoiler: boolean;
}

function readTag(token: string): Tag {
  const name = /^<\/?([a-zA-Z][a-zA-Z0-9-]*)/.exec(token)?.[1].toLowerCase();
  if (!name) return { key: token, name: "", inline: false, opens: false, spoiler: false };
  if (token.startsWith("</")) return { key: `</${name}>`, name, inline: INLINE.has(name), opens: false, spoiler: false };
  const attributes = [...token.slice(name.length + 1, -1).matchAll(ATTRIBUTE)].map((m) => {
    const key = m[1].toLowerCase();
    return { key, value: WORDS.has(key) ? "..." : m[2] ?? m[3] ?? m[4] ?? "" };
  });
  const spoiler = attributes.some((a) => a.key === "class" && a.value.toLowerCase().split(/\s+/).includes("spoiler"));
  const written = attributes.map((a) => ` ${a.key}="${a.value}"`).sort().join("");
  return { key: `<${name}${written}>`, name, inline: INLINE.has(name) && !spoiler, opens: true, spoiler };
}

/** The text and the inline tags up to a block tag (null: the end of the page). */
interface Run {
  readonly inline: string[];
  readonly nested: boolean;
  readonly text: boolean;
  readonly block: string | null;
}

/** Whether the inline tags close in the order they open. */
function isNested(tags: readonly string[]): boolean {
  const open: string[] = [];
  for (const tag of tags) {
    const name = /^<\/?([a-z0-9-]+)/.exec(tag)?.[1] ?? "";
    if (tag.startsWith("</")) {
      if (open.pop() !== name) return false;
    } else if (!VOID.has(name)) {
      open.push(name);
    }
  }
  return open.length === 0;
}

function runsOf(html: string): Run[] {
  const runs: Run[] = [];
  let inline: string[] = [];
  let text = "";
  let at = 0;
  // Inside an inline spoiler (a span): its own closing tag ends a block too.
  let spoiler: { name: string; depth: number } | null = null;
  const end = (block: string | null): void => {
    runs.push({ inline: [...inline].sort(), nested: isNested(inline), text: text.replace(/&nbsp;/g, " ").trim() !== "", block });
    inline = [];
    text = "";
  };
  for (const m of html.matchAll(TOKEN)) {
    text += html.slice(at, m.index);
    at = m.index + m[0].length;
    const tag = readTag(m[0]);
    if (spoiler) {
      if (tag.name === spoiler.name) spoiler.depth += tag.opens ? 1 : -1;
    } else if (tag.spoiler) {
      spoiler = { name: tag.name, depth: 1 };
    }
    const closes = spoiler?.depth === 0;
    if (closes) spoiler = null;
    if (tag.inline && !closes) inline.push(tag.key);
    else end(tag.key);
  }
  text += html.slice(at);
  end(null);
  return runs;
}

/** The first piece of the HTML that is not a whole, plainly written tag but that a browser may read as one, or null. */
function brokenTag(html: string): string | null {
  let at = 0;
  for (const m of html.matchAll(TOKEN)) {
    const between = TAG_START.exec(html.slice(at, m.index));
    if (between) return html.slice(at + between.index, m.index);
    if (!m[0].startsWith("<!--") && !CLEAN_TAG.test(m[0])) return m[0];
    at = m.index + m[0].length;
  }
  const rest = TAG_START.exec(html.slice(at));
  return rest && html.slice(at + rest.index);
}

/** What differs first between the English HTML and its translation, or null when they have the same shape. */
export function htmlDifference(english: string, translated: string): string | null {
  const broken = brokenTag(translated);
  if (broken) return `a tag is not written out whole: ${broken.slice(0, 80)}`;
  const [en, other] = [runsOf(english), runsOf(translated)];
  for (const [i, run] of en.entries()) {
    const own = other[i];
    const where = `before ${run.block ?? "the end"} (tag ${i + 1})`;
    if (!own) return `the text ends where the English has ${run.block ?? "more"} (tag ${i + 1})`;
    if (own.inline.join("") !== run.inline.join("")) {
      const missing = withoutEach(run.inline, own.inline);
      const extra = withoutEach(own.inline, run.inline);
      return `the tags differ ${where}: ${[missing.length ? `missing ${missing.join(" ")}` : "", extra.length ? `not in the English ${extra.join(" ")}` : ""].filter(Boolean).join(", ")}`;
    }
    if (own.block !== run.block) return `${own.block ?? "the end"} stands where the English has ${run.block ?? "the end"} (tag ${i + 1})`;
    if (run.nested && !own.nested) return `the inline tags are not closed in order ${where}`;
    if (own.text !== run.text) return run.text ? `there is no text ${where}` : `there is text the English does not have ${where}`;
  }
  return null;
}

/** `list` without one of each in `taken`. */
function withoutEach(list: readonly string[], taken: readonly string[]): string[] {
  const left = [...taken];
  return list.filter((tag) => {
    const i = left.indexOf(tag);
    if (i >= 0) left.splice(i, 1);
    return i < 0;
  });
}
