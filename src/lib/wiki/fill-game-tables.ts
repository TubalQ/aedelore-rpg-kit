import { translate } from "@/lib/i18n";
import { BASE_LOCALE, TRANSLATED_LOCALES } from "@/lib/i18n/locales";
import { LocaleSchema, type Locale } from "@/lib/schemas/preferences";
import type { Bestiary } from "@/lib/schemas/system-data";
import { creatureBySlug } from "@/lib/domain/creatures";
import type { GameSystem } from "@/systems/types";
import { cellText, creatureTableModel, gameTableChoices, gameTableModel, type DataTableId, type GameTableModel } from "./data-tables";
import { MCP_GAME_TABLES, encode, gameTablePlaceholder, splitGameTables, type GameTableId, type GameTableRef, type WikiSegment } from "./game-tables";

// The public wiki API (/api/wiki/...) serves a page's game tables as HTML
// tables, written where the placeholder stood, so the MCP reads them as it
// reads any table on a page. They are in the language the API was asked for
// (`?lang`, English without it), labels and a creature's own texts alike,
// also when the page itself has no version in it and comes in English: the
// tables are game data in the reader's language, as on the website, where
// the stat rows and the data tables follow the reader's locale whatever the
// language of the page's text. A creature's stat
// row is read from the creatures kind, the other tables from the game system. The void stages stay a placeholder: the
// MCP fills those itself (MCP_GAME_TABLES). So does a creature the creatures
// kind does not have, which shows nothing.

const escape = (v: string): string =>
  v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const isCreatureTable = (id: GameTableId): id is "creature" => id === "creature";
const isDataTable = (id: GameTableId): id is DataTableId => !isCreatureTable(id) && !(MCP_GAME_TABLES as readonly string[]).includes(id);
const tablesOf = (html: string | null | undefined): GameTableRef[] =>
  html ? splitGameTables(html).filter((s: WikiSegment): s is GameTableRef => "table" in s) : [];

/** A game table as plain HTML in one language. */
export function gameTableHtml(model: GameTableModel, locale: Locale): string {
  const right = (align: "right" | undefined): string => (align ? ' style="text-align: right;"' : "");
  if (model.rows.length === 0) return `<p><em>${escape(translate(model.empty.key, locale, model.empty.vars))}</em></p>`;
  const head = model.columns.map((c) => `<th${right(c.align)}>${escape(translate(c.label, locale))}</th>`).join("");
  const body = model.rows
    .map((row) => `<tr>${row.map((cell, i) => `<td${right(model.columns[i]?.align)}>${escape(cellText(cell, locale))}</td>`).join("")}</tr>`)
    .join("\n");
  const note = model.note ? `\n<p>${escape(translate(model.note.key, locale, model.note.vars))}</p>` : "";
  return `<table>\n<thead><tr>${head}</tr></thead>\n<tbody>\n${body}\n</tbody>\n</table>${note}`;
}

/** Whether a page has a table this API fills from the game system (the system is only read then). */
export function hasDataTables(html: string | null | undefined): boolean {
  return tablesOf(html).some((t) => isDataTable(t.table));
}

/** Whether a page shows a creature's stat row (the creatures kind is only read then). */
export function hasCreatureTables(html: string | null | undefined): boolean {
  return tablesOf(html).some((t) => isCreatureTable(t.table));
}

/** A creature's stat row as HTML, or null when the creatures kind has no creature with that slug. */
function creatureHtml(slug: string | undefined, creatures: Bestiary | null, locale: Locale): string | null {
  const creature = slug === undefined || !creatures ? undefined : creatureBySlug(creatures, slug);
  return creature && creatures ? gameTableHtml(creatureTableModel(creature, creatures), locale) : null;
}

/**
 * The page's HTML with its game tables written in, in `locale`. The void
 * stages, and a table whose data was not passed or does not have it, stay
 * placeholders.
 */
export function fillGameTables(
  html: string,
  system: GameSystem | null,
  creatures: Bestiary | null = null,
  locale: Locale = "en",
): string {
  if (!(system && hasDataTables(html)) && !(creatures && hasCreatureTables(html))) return html;
  return splitGameTables(html)
    .map((s) => {
      if ("html" in s) return s.html;
      const filled = isCreatureTable(s.table)
        ? creatureHtml(s.of, creatures, locale)
        : isDataTable(s.table) && system
          ? gameTableHtml(gameTableModel({ ...s, table: s.table }, system), locale)
          : null;
      return filled ?? gameTablePlaceholder(s.table, s.of, s.view);
    })
    .join("");
}

/**
 * Entries of the public wiki API with their game tables filled in; the game
 * system and the creatures are each read once, and only when a page needs
 * them. One rule for every table, creature stat rows and data tables alike:
 * they are in `requested`, the language the caller asked for, even on a page
 * served in English because it has no version in that language. Without `requested`
 * each entry's own `lang` is used (English when it has none).
 */
export async function withGameTables<T extends object>(
  entries: T[],
  loadSystem: () => Promise<GameSystem>,
  loadCreatures: () => Promise<Bestiary>,
  requested?: Locale,
): Promise<T[]> {
  const contentOf = (e: T): string | null => ("content" in e && typeof e.content === "string" ? e.content : null);
  const needsSystem = entries.some((e) => hasDataTables(contentOf(e)));
  const needsCreatures = entries.some((e) => hasCreatureTables(contentOf(e)));
  if (!needsSystem && !needsCreatures) return entries;
  const [system, creatures] = await Promise.all([needsSystem ? loadSystem() : null, needsCreatures ? loadCreatures() : null]);
  return entries.map((e) => {
    const content = contentOf(e);
    if (content === null) return e;
    const locale: Locale = requested ?? ("lang" in e ? LocaleSchema.catch(BASE_LOCALE).parse(e.lang) : BASE_LOCALE);
    const filled = fillGameTables(content, system, creatures, locale);
    return filled === content ? e : { ...e, content: filled };
  });
}

/** A game table as wiki search sees it: a pattern for its placeholder in a page's HTML, and the words in its rows. */
export interface GameTableSearchText {
  /** A Postgres regular expression matching the placeholder's opening tag, its attributes in any order. */
  readonly pattern: string;
  /** The words of its rows in English. */
  readonly text: string;
  /** The words of its rows in Swedish (a name with no Swedish label is the same in both). */
  readonly textSv: string;
  /** The words of its rows in the reader's language, when that is neither. */
  readonly textOwn?: string;
}

const regexLiteral = (v: string): string => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const hasAttr = (name: string, value: string): string => `(?=[^>]*\\s${name}="${regexLiteral(encode(value))}")`;

/**
 * The game tables a wiki search can find a page by, so a search for a weapon,
 * armor piece or ability still finds the page whose table shows it: each
 * table and part with the words of its rows in English, in Swedish and in
 * `lang`, the reader's language,
 * descriptions left out (a cheat sheet is found by an ability's name, not
 * every word about it).
 */
export function gameTableSearchTexts(system: GameSystem, lang: Locale): GameTableSearchText[] {
  return gameTableChoices(system).flatMap((ref): GameTableSearchText[] => {
    if (!isDataTable(ref.table) || ref.view) return [];
    const model = gameTableModel({ ...ref, table: ref.table }, system);
    const shown = model.columns.flatMap((c, i) => (c.label === "gameTable.description" ? [] : [i]));
    const words = (locale: Locale): string => model.rows.map((row) => shown.map((i) => cellText(row[i] ?? "", locale)).join(" ")).join("\n");
    const text = words("en");
    if (!text) return [];
    const part = ref.of === undefined ? "(?![^>]*\\sdata-of=)" : hasAttr("data-of", ref.of);
    return [{ pattern: `<div${hasAttr("data-game-table", ref.table)}${part}[^>]*>`, text, textSv: words("sv"), ...(TRANSLATED_LOCALES.includes(lang) ? { textOwn: words(lang) } : {}) }];
  });
}
