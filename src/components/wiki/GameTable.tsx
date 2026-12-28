"use client";

import { useT } from "@/lib/i18n";
import { cellText, type GameTableModel } from "@/lib/wiki/data-tables";
import type { GameTableId } from "@/lib/wiki/game-tables";

// A wiki table from the game data (lib/wiki/data-tables.ts), in the reader's
// language: a rules page holds a placeholder instead of a copy of the data.
// The table is tagged with that language, as the page's text may be in the other.
export function GameTable({ table, model }: { table: GameTableId; model: GameTableModel }) {
  const { t, locale } = useT();
  if (model.rows.length === 0) return <p lang={locale} className="my-4 text-text-muted italic">{t(model.empty.key, model.empty.vars)}</p>;
  const align = (i: number): string => (model.columns[i]?.align === "right" ? "text-right" : "text-left");

  return (
    <div lang={locale} className="my-6 overflow-x-auto" data-game-table-filled={table}>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border text-text-muted">
            {model.columns.map((c, i) => (
              <th key={c.label} scope="col" className={`py-2 pr-3 ${align(i)}`}>
                {t(c.label)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border align-top">
          {model.rows.map((row, r) => (
            <tr key={r}>
              {row.map((cell, i) =>
                i === 0 ? (
                  <th key={i} scope="row" className="py-2 pr-3 text-left font-semibold text-text-base">
                    {cellText(cell, locale)}
                  </th>
                ) : (
                  <td key={i} className={`py-2 pr-3 text-text-base ${align(i)}`}>
                    {cellText(cell, locale)}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {model.note && <p className="mt-2 text-sm text-text-muted">{t(model.note.key, model.note.vars)}</p>}
    </div>
  );
}
