import type { Locale } from "@/lib/schemas/preferences";
import type { Bestiary, Creature } from "@/lib/schemas/system-data";
import { splitAfterAnchor, statsAnchor } from "@/lib/wiki/creature-stats";
import { splitGameTables, type GameTableRef } from "@/lib/wiki/game-tables";
import type { TocItem } from "@/lib/wiki/headings";
import { prepareWikiHtml, type PreparedWikiHtml } from "@/lib/wiki/prepare";

/** A piece of a page's text as WikiBody shows it, in order. */
export type WikiBodyPiece =
  /** HTML ready to show; `continued` when it is not the start of the text (its first paragraph is no lead-in). */
  | { html: PreparedWikiHtml; continued: boolean }
  /** A table from the game data in place of its placeholder. */
  | { table: GameTableRef }
  /** The page's own creature's stat row. */
  | { stats: PageCreature };

/** A bestiary page's own creature, with the creatures kind it is read from. */
export interface PageCreature {
  creature: Creature;
  data: Bestiary;
}

export interface WikiBodyModel {
  pieces: WikiBodyPiece[];
  /** The page has no text (a creature's stat row can still be shown). */
  empty: boolean;
  /** The page's sections, for the table of contents. */
  toc: TocItem[];
}

type Draft = { html: string; continued: boolean } | { table: GameTableRef } | { stats: PageCreature };

function pieces(html: string, continued: boolean): Draft[] {
  return splitGameTables(html).map((s, i): Draft => ("table" in s ? { table: s } : { html: s.html, continued: continued || i > 0 }));
}

/**
 * A wiki page's text in the pieces it is shown in, prepared on the server.
 * A bestiary page shows its creature's stat row after the paragraph with the
 * threat level (above the text when there is none); the paragraph is looked
 * for in the language of the page's text. A game table placeholder becomes
 * that table.
 */
export function wikiBodyModel(
  content: string | null,
  { contentLang, locale, creature }: { contentLang: Locale; locale: Locale; creature: PageCreature | null },
): WikiBodyModel {
  const split = creature && content ? splitAfterAnchor(content, statsAnchor(creature.data, contentLang)) : null;
  const stats: Draft[] = creature ? [{ stats: creature }] : [];
  const drafts: Draft[] = split
    ? [...pieces(split.before, false), ...stats, ...pieces(split.after, true)]
    : [...stats, ...(content ? pieces(content, false) : [])];

  const html = drafts.flatMap((d) => ("html" in d ? [d.html] : []));
  const ready = prepareWikiHtml(html, locale);
  let next = 0;
  const out = drafts.map((d): WikiBodyPiece => ("html" in d ? { html: ready.parts[next++], continued: d.continued } : d));
  return { pieces: out, empty: !content, toc: ready.toc };
}
