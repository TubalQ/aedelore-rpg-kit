import type { Locale } from "@/lib/schemas/preferences";
import type { Bestiary } from "@/lib/schemas/system-data";
import { readerText } from "@/lib/i18n/game-texts";

// Where a bestiary page shows its creature's stat row: after the paragraph
// that holds the anchor text (the creatures kind's `wiki.after`, "Threat
// Level" in Aedelore's bestiary, and `wiki.afterSv` in a page's Swedish
// version). The page's own HTML is left as it is; the stat row is rendered
// between its two halves.

// Containers a split must not cut through: both halves are rendered on their
// own, so a half with an unclosed one would be repaired by the sanitizer.
// The MCP keeps a copy for its game tables (mcp/src/tools/wiki-text.ts), held
// equal by src/lib/schemas/mcp-contract.test.ts.
export const CONTAINERS = ["div", "blockquote", "ul", "ol", "table", "section", "details", "aside", "figure"];

/** Whether no container is left open in a piece of a page (CONTAINERS). */
export function balanced(html: string): boolean {
  return CONTAINERS.every((tag) => {
    const open = html.match(new RegExp(`<${tag}\\b`, "gi"))?.length ?? 0;
    const close = html.match(new RegExp(`</${tag}\\s*>`, "gi"))?.length ?? 0;
    return open === close;
  });
}

/**
 * The page's HTML in two halves around the end of the paragraph with
 * `anchor`, or null when there is no such paragraph outside a container (the
 * stat row then goes above the text).
 */
export function splitAfterAnchor(html: string, anchor: string): { before: string; after: string } | null {
  if (!anchor.trim()) return null;
  const at = html.indexOf(anchor);
  if (at < 0) return null;
  const close = /<\/p\s*>/i.exec(html.slice(at));
  if (!close) return null;
  const cut = at + close.index + close[0].length;
  const before = html.slice(0, cut);
  if (!balanced(before)) return null;
  return { before, after: html.slice(cut) };
}

/**
 * The anchor text in a page written in `lang`: the Swedish one in a Swedish
 * version when the creatures kind has one, the translation of the English one
 * in a further language, else the English one.
 */
export function statsAnchor(data: Pick<Bestiary, "wiki" | "texts">, lang: Locale): string {
  return readerText(data.texts, lang)(data.wiki.after, data.wiki.afterSv);
}
