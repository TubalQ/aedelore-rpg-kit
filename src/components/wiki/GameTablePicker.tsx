"use client";

import { useT } from "@/lib/i18n";
import { gameTableChoices } from "@/lib/wiki/data-tables";
import { gameTableName } from "@/lib/wiki/game-table-name";
import type { GameTableRef } from "@/lib/wiki/game-tables";
import { getSystem } from "@/systems/runtime";

// The wiki editor's list of tables from the game data: picking one inserts its
// placeholder at the cursor, and the list goes back to its title.
export function GameTablePicker({ onPick }: { onPick: (ref: GameTableRef) => void }) {
  const { t, locale } = useT();
  const choices = gameTableChoices(getSystem());
  return (
    <select
      aria-label={t("wikiAdmin.gameTableInsert")}
      className="rounded bg-bg-surface px-2 py-1 text-sm text-text-muted hover:text-text-base"
      value=""
      onChange={(e) => {
        const ref = choices[Number(e.target.value)];
        if (ref) onPick(ref);
      }}
    >
      <option value="">{t("wikiAdmin.gameTableInsert")}</option>
      {choices.map((ref, i) => (
        <option key={`${ref.table}:${ref.of ?? ""}:${ref.view ?? ""}`} value={i}>
          {gameTableName(ref, locale)}
        </option>
      ))}
    </select>
  );
}
