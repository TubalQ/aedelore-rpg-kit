import type { Locale } from "@/lib/schemas/preferences";
import type { Bestiary } from "@/lib/schemas/system-data";
import type { GameSystem } from "@/systems/types";
import { creatureBySlug } from "@/lib/domain/creatures";
import { gameTableModel } from "@/lib/wiki/data-tables";
import type { GameTableRef } from "@/lib/wiki/game-tables";
import type { WikiBodyModel } from "@/lib/wiki/body";
import { CreatureStats } from "@/components/wiki/CreatureStats";
import { GameTable } from "@/components/wiki/GameTable";
import { VoidStages } from "@/components/wiki/VoidStages";
import { WikiContent } from "@/components/wiki/WikiContent";
import { T } from "@/components/ui/t";

interface WikiBodyProps {
  /** The page's text in its pieces, prepared on the server (lib/wiki/body.ts), with a bestiary page's own creature. */
  model: WikiBodyModel;
  /** The reader's language: a creature's own texts (name, traits) follow it, as the labels do. */
  locale?: Locale;
  /** The creatures kind, for a creature's stat row placeholder (null when it was not read). */
  creatures: Bestiary | null;
  /** The game data, read for a page with a table from the game system (null without). */
  system: GameSystem | null;
}

type TableData = Pick<WikiBodyProps, "creatures" | "system"> & { locale: Locale };

/**
 * A game table from the data; only the rows go to the browser, not the whole
 * system. A creature's stat row is any creature's of the creatures kind, by
 * its slug; an unknown slug shows nothing.
 */
function Table({ refTo, data: { creatures, system, locale } }: { refTo: GameTableRef; data: TableData }) {
  if (refTo.table === "void-stages") return <VoidStages stages={system?.voidCorruption?.stages ?? []} />;
  if (refTo.table === "creature") {
    const creature = creatures && refTo.of !== undefined ? creatureBySlug(creatures, refTo.of) : undefined;
    return creature && creatures ? <CreatureStats creature={creature} data={creatures} locale={locale} /> : null;
  }
  if (!system) return null;
  return <GameTable table={refTo.table} model={gameTableModel({ ...refTo, table: refTo.table }, system)} />;
}

// A wiki page's text: its HTML pieces, the game tables between them, and a
// bestiary page's own stat row, in the order lib/wiki/body.ts put them. The
// stat rows are in the reader's language.
export function WikiBody({ model, locale = "en", creatures, system }: WikiBodyProps) {
  const data: TableData = { creatures, system, locale };
  return (
    <>
      {model.pieces.map((p, i) =>
        "html" in p ? (
          <WikiContent key={i} html={p.html} continued={p.continued} />
        ) : "table" in p ? (
          <Table key={i} refTo={p.table} data={data} />
        ) : (
          <CreatureStats key={i} creature={p.stats.creature} data={p.stats.data} locale={locale} />
        ),
      )}
      {model.empty && <p className="text-text-muted italic"><T k="wiki.noContent" /></p>}
    </>
  );
}
