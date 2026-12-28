"use client";

import { useT } from "@/lib/i18n";
import type { StashEnemy } from "@/lib/schemas/stash";
import { localizeCreature } from "@/lib/domain/creatures";
import { creatureToEnemyTemplate } from "@/lib/session/enemy-template";
import { useCreatures } from "@/hooks/useCreatures";

const field = "min-h-11 w-full rounded-lg border border-border bg-bg-base px-3 text-sm text-text-base focus:border-accent-gold focus:outline-none";

/**
 * "Start from a creature in the bestiary": picking one fills the template's
 * fields from its stat row. Hidden when the system has no bestiary.
 */
export function StashEnemyCreaturePick({ onPick }: { onPick: (fields: StashEnemy) => void }) {
  const { t, locale } = useT();
  const { data } = useCreatures();
  if (!data || data.creatures.length === 0) return null;
  return (
    <label className="flex flex-col gap-1.5 text-xs text-text-muted">
      {t("stash.enemyFromCreature")}
      <div className="min-w-0">
        <select
          value=""
          onChange={(e) => {
            const creature = data.creatures.find((c) => c.slug === e.target.value);
            if (creature) onPick(creatureToEnemyTemplate(creature, data, { t, locale }));
          }}
          className={field}
        >
          <option value="">{t("stash.enemyPickCreature")}</option>
          {data.creatures.map((c) => (
            <option key={c.slug} value={c.slug}>
              {localizeCreature(c, locale, data).name}
            </option>
          ))}
        </select>
      </div>
    </label>
  );
}
