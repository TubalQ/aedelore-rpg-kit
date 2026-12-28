import { getGameData } from "../game-data/loader.js";
import { htmlToText } from "./helpers.js";
import { renderVoidStages } from "./characters/sheet.js";

// A wiki page as text for the AI, with its game tables filled in: a page holds
// a placeholder (<div data-game-table="void-stages"></div>) where the app
// shows a table from the game data, and the AI gets the same values here.
// Copies of the app's src/lib/wiki/game-tables.ts and creature-stats.ts (the
// MCP is built separately): GAME_TABLES is compared with /api/contracts on
// every game-data load, and the pattern and the containers are held equal by
// the app's src/lib/schemas/mcp-contract.test.ts.

/** Mirrors the app's GAME_TABLES: the game tables a wiki page can hold. */
export const GAME_TABLES = ["void-stages"] as const;
type GameTableId = (typeof GAME_TABLES)[number];

export const GAME_TABLE = /<div\b[^>]*\bdata-game-table="([a-z0-9-]+)"[^>]*>\s*<\/div>/gi;
export const CONTAINERS = ["div", "blockquote", "ul", "ol", "table", "section", "details", "aside", "figure"];
const MARK = /\u0000(\d+)\u0000/g;

const isGameTable = (id: string): id is GameTableId => (GAME_TABLES as readonly string[]).includes(id);

/** Whether no container is left open before a placeholder (the app shows none inside a box or list). */
function balanced(html: string): boolean {
  return CONTAINERS.every((tag) => {
    const open = html.match(new RegExp(`<${tag}\\b`, "gi"))?.length ?? 0;
    const close = html.match(new RegExp(`</${tag}\\s*>`, "gi"))?.length ?? 0;
    return open === close;
  });
}

/**
 * Mirrors the app's LOCALES (held equal by its mcp-contract.test.ts): the languages a page is read in; its game tables follow it, as they do in the API.
 */
export const WIKI_LANGS = ["sv", "en", "es"] as const;
export type WikiTextLang = (typeof WIKI_LANGS)[number];

/** The `lang` of the tools that search the wiki. */
export const SEARCH_LANG_HELP =
  "Language of the search words and the results: en (default), sv or es. English and Swedish words are always found; words in another language only with its lang.";

function gameTableText(id: GameTableId, lang: WikiTextLang): string {
  switch (id) {
    case "void-stages":
      // The stages without the meter's own heading (the page has one), and
      // each stage a level below the page's own headings.
      return renderVoidStages(getGameData().voidCorruption?.stages ?? [], lang, getGameData().voidCorruption?.texts)
        .replace(/^# [^\n]*\n\n/, "")
        .replace(/^## /gm, "#### ");
  }
}

/**
 * The page as text with its game tables filled in, in `lang`: the language the
 * reader asked for (the API fills its own tables in that language too, even
 * on a page that has no version in it). A placeholder with an id the MCP
 * does not know, or one inside a box or list, gives nothing, as in the app.
 */
export function wikiHtmlToText(html: string, lang: WikiTextLang = "en"): string {
  const tables: GameTableId[] = [];
  const marked = html.replace(GAME_TABLE, (m: string, id: string, at: number) =>
    isGameTable(id) && balanced(html.slice(0, at)) ? `<p>\u0000${tables.push(id) - 1}\u0000</p>` : m,
  );
  return htmlToText(marked).replace(MARK, (_m, i: string) => {
    const id = tables[Number(i)];
    return id ? gameTableText(id, lang) : "";
  }).trim();
}
