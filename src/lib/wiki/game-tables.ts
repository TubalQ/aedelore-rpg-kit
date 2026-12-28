import { balanced } from "@/lib/wiki/creature-stats";

// A wiki page can show a table from the game data instead of a copy of it: an
// empty placeholder in the page's HTML, <div data-game-table="<id>"></div>,
// is filled when the page is shown, in the reader's language. A table of one
// part of the data names it in data-of: a weapon category, a body part or a
// class (<div data-game-table="abilities" data-of="Warrior"></div>), and
// data-view="compact" asks for the table's short form (abilities without their
// descriptions, for a cheat sheet). A creature's stat row is a table of the
// creatures kind, named by its slug (<div data-game-table="creature"
// data-of="<slug>"></div>), so a page can show another creature's row than its
// own (a variant merged into it). The page's HTML is left as it is; the table
// is rendered between its pieces. The editor keeps the placeholder
// (wiki-extensions.ts) and can insert one.

export const GAME_TABLES = [
  "void-stages",
  "modifiers",
  "attributes",
  "body-parts",
  "weapons",
  "ammunition",
  "armor",
  "shields",
  "abilities",
  "arcana",
  "creature",
] as const;
export type GameTableId = (typeof GAME_TABLES)[number];

/**
 * The tables the MCP fills itself from /api/game-data (read_wiki_page,
 * get_rules). The public wiki API fills every other table into the page's
 * HTML (fill-game-tables.ts), so the MCP reads them as any table.
 */
export const MCP_GAME_TABLES = ["void-stages"] as const satisfies readonly GameTableId[];

/** The forms a table can take besides its full one (data-view). */
export const GAME_TABLE_VIEWS = ["compact"] as const;
export type GameTableView = (typeof GAME_TABLE_VIEWS)[number];

/** A placeholder as the page holds it: the table, the part of the data it shows, and its form. */
export type GameTableRef = { table: GameTableId; of?: string; view?: GameTableView };
export type WikiSegment = { html: string } | GameTableRef;

// The MCP keeps copies of MCP_GAME_TABLES (compared through /api/contracts)
// and of this pattern (held equal by src/lib/schemas/mcp-contract.test.ts).
export const PLACEHOLDER = /<div\b[^>]*\bdata-game-table="([a-z0-9-]+)"[^>]*>\s*<\/div>/gi;
const OF = /\bdata-of="([^"]*)"/i;
const VIEW = /\bdata-view="([^"]*)"/i;

export const isGameTable = (id: string): id is GameTableId => (GAME_TABLES as readonly string[]).includes(id);
const isView = (v: string | undefined): v is GameTableView => (GAME_TABLE_VIEWS as readonly (string | undefined)[]).includes(v);

const ENTITIES: Record<string, string> = { "&amp;": "&", "&quot;": '"', "&#39;": "'", "&#x27;": "'", "&lt;": "<", "&gt;": ">" };
const decode = (v: string): string => v.replace(/&(?:amp|quot|#39|#x27|lt|gt);/g, (e) => ENTITIES[e] ?? e);
export const encode = (v: string): string => v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The placeholder's attributes for a table (the editor writes them). */
export function gameTablePlaceholderAttrs({ table, of, view }: GameTableRef): Record<string, string> {
  return { "data-game-table": table, ...(of ? { "data-of": of } : {}), ...(view ? { "data-view": view } : {}) };
}

/** The placeholder's HTML for a table, as a page holds it. */
export function gameTablePlaceholder(id: GameTableId, of?: string, view?: GameTableView): string {
  const attrs = Object.entries(gameTablePlaceholderAttrs({ table: id, of, view }));
  return `<div ${attrs.map(([k, v]) => `${k}="${encode(v)}"`).join(" ")}></div>`;
}

/** The table, part and form a placeholder's attributes name, or null for a table the wiki does not know (an unknown form is the full table). */
export function gameTableRef(id: string, attributes: string): GameTableRef | null {
  if (!isGameTable(id)) return null;
  const of = OF.exec(attributes)?.[1];
  const view = VIEW.exec(attributes)?.[1];
  return { table: id, ...(of ? { of: decode(of) } : {}), ...(isView(view) ? { view } : {}) };
}

/**
 * The page's HTML in pieces around its game tables. A placeholder with an id
 * the wiki does not know, or one inside a box or list (a piece would be cut
 * through a container), stays in the HTML, where it shows nothing.
 */
export function splitGameTables(html: string): WikiSegment[] {
  const out: WikiSegment[] = [];
  let from = 0;
  for (const m of html.matchAll(PLACEHOLDER)) {
    const ref = gameTableRef(m[1], m[0]);
    const at = m.index ?? 0;
    if (!ref || !balanced(html.slice(0, at))) continue;
    if (at > from) out.push({ html: html.slice(from, at) });
    out.push(ref);
    from = at + m[0].length;
  }
  if (from < html.length) out.push({ html: html.slice(from) });
  return out;
}

/**
 * Whether a page has a game table filled from the game system (the system is
 * only read then): every table but a creature's row, which is read from the
 * creatures kind.
 */
export function hasSystemTables(html: string | null): boolean {
  return !!html && splitGameTables(html).some((s) => "table" in s && s.table !== "creature");
}
