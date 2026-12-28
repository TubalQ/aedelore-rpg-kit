import { describe, expect, it } from "vitest";
import { translate } from "@/lib/i18n";
import { describeGameTable, gameTableName } from "./game-table-name";
import {
  GAME_TABLES,
  MCP_GAME_TABLES,
  gameTablePlaceholder,
  gameTablePlaceholderAttrs,
  gameTableRef,
  hasSystemTables,
  splitGameTables,
} from "./game-tables";

describe("game tables in a wiki page", () => {
  it("cuts the page around a placeholder", () => {
    const html = `<h2>Void</h2><p>Text.</p>${gameTablePlaceholder("void-stages")}<p>After.</p>`;
    expect(splitGameTables(html)).toEqual([{ html: "<h2>Void</h2><p>Text.</p>" }, { table: "void-stages" }, { html: "<p>After.</p>" }]);
    expect(hasSystemTables(html)).toBe(true);
  });

  it("takes a placeholder with more attributes, and one at either end", () => {
    expect(splitGameTables('<div class="x" data-game-table="void-stages" id="v"> </div>')).toEqual([{ table: "void-stages" }]);
    expect(splitGameTables(`${gameTablePlaceholder("void-stages")}<p>a</p>`)).toEqual([{ table: "void-stages" }, { html: "<p>a</p>" }]);
  });

  it("leaves an unknown table, and one inside a box, in the HTML", () => {
    const unknown = '<p>a</p><div data-game-table="dragons"></div>';
    expect(splitGameTables(unknown)).toEqual([{ html: unknown }]);
    const boxed = `<div class="box">${gameTablePlaceholder("void-stages")}</div>`;
    expect(splitGameTables(boxed)).toEqual([{ html: boxed }]);
    expect(hasSystemTables(boxed)).toBe(false);
    expect(hasSystemTables(null)).toBe(false);
  });

  it("reads the part of the data a table shows, decoding the attribute", () => {
    const html = `<h3>Rogue</h3>${gameTablePlaceholder("abilities", 'Rogue/Scout & "Co"')}<div data-of="Ranged" data-game-table="weapons"></div>`;
    expect(html).toContain('data-of="Rogue/Scout &amp; &quot;Co&quot;"');
    expect(splitGameTables(html)).toEqual([
      { html: "<h3>Rogue</h3>" },
      { table: "abilities", of: 'Rogue/Scout & "Co"' },
      { table: "weapons", of: "Ranged" },
    ]);
    expect(gameTableRef("modifiers", "")).toEqual({ table: "modifiers" });
    expect(gameTableRef("dragons", 'data-of="x"')).toBeNull();
    expect(gameTablePlaceholderAttrs({ table: "armor", of: "head" })).toEqual({ "data-game-table": "armor", "data-of": "head" });
  });

  it("reads a table's compact view, and takes an unknown view for the full table", () => {
    const compact = gameTablePlaceholder("abilities", "Mage", "compact");
    expect(compact).toBe('<div data-game-table="abilities" data-of="Mage" data-view="compact"></div>');
    expect(splitGameTables(compact)).toEqual([{ table: "abilities", of: "Mage", view: "compact" }]);
    expect(splitGameTables('<div data-view="compact" data-game-table="abilities" data-of="Mage"></div>')).toEqual([{ table: "abilities", of: "Mage", view: "compact" }]);
    expect(gameTableRef("abilities", 'data-of="Mage" data-view="tiny"')).toEqual({ table: "abilities", of: "Mage" });
    expect(gameTablePlaceholderAttrs({ table: "abilities", of: "Mage", view: "compact" })).toEqual({ "data-game-table": "abilities", "data-of": "Mage", "data-view": "compact" });
  });

  it("reads a creature's stat row by its slug, decoding the attribute", () => {
    const html = `<h2>Variant</h2>${gameTablePlaceholder("creature", "cave-toad")}<p>After.</p>`;
    expect(html).toContain('<div data-game-table="creature" data-of="cave-toad"></div>');
    expect(splitGameTables(html)).toEqual([{ html: "<h2>Variant</h2>" }, { table: "creature", of: "cave-toad" }, { html: "<p>After.</p>" }]);
    // The row is read from the creatures kind: the page needs no game system for it.
    expect(hasSystemTables(html)).toBe(false);
    expect(hasSystemTables(`${html}${gameTablePlaceholder("void-stages")}`)).toBe(true);
    expect(gameTableRef("creature", 'data-of="toad &amp; &quot;kin&quot;"')).toEqual({ table: "creature", of: 'toad & "kin"' });
    expect(gameTablePlaceholder("creature", 'toad & "kin"')).toBe('<div data-game-table="creature" data-of="toad &amp; &quot;kin&quot;"></div>');
    // Only the id names the table: "creatures" is not one, and stays in the HTML.
    const unknown = '<div data-game-table="creatures" data-of="cave-toad"></div>';
    expect(splitGameTables(unknown)).toEqual([{ html: unknown }]);
  });

  it("names a creature's stat row in the editor by its slug", () => {
    for (const locale of ["sv", "en"] as const) {
      const kind = translate("gameTable.kind.creature", locale);
      expect(gameTableName({ table: "creature", of: "cave-toad" }, locale)).toBe(translate("gameTable.part", locale, { table: kind, of: "cave-toad" }));
      expect(describeGameTable({ "data-game-table": "creature", "data-of": "cave-toad" }, locale)).toContain("cave-toad");
    }
  });

  it("the tables the MCP fills itself are game tables", () => {
    for (const id of MCP_GAME_TABLES) expect(GAME_TABLES).toContain(id);
  });
});

