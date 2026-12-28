"use client";

import { RefreshCw } from "lucide-react";
import { useT } from "@/lib/i18n";
import { useDictionaries } from "@/lib/i18n/use-t";
import type { EncounterEnemy } from "@/lib/schemas/session";
import { changedSources, updateFromTemplate } from "@/lib/session/enemy-template";
import { useEnemySources } from "@/hooks/useEnemySources";

interface EnemyTemplateUpdatesProps {
  campaignId: number;
  enemies: EncounterEnemy[];
  disabled: boolean;
  onChange: (enemies: EncounterEnemy[]) => void;
}

/**
 * "The template has changed, update?" for a planned encounter: one line per
 * template whose copies here are older than its last change and differ from
 * it, or bestiary creature that changed since its copies here were made. Update rewrites those copies (names kept, full
 * HP) in the editor's own copy. Encounters that started or ended never show it.
 * A copy keeps its language, so Update waits for the dictionaries of the
 * languages the copies are in.
 */
export function EnemyTemplateUpdates({ campaignId, enemies, disabled, onChange }: EnemyTemplateUpdatesProps) {
  const { t } = useT();
  const { lookup } = useEnemySources(campaignId);
  const changed = changedSources(enemies, lookup);
  const ready = useDictionaries(changed.flatMap((c) => c.locales));
  if (changed.length === 0) return null;
  return (
    <ul className="flex flex-col gap-2">
      {changed.map((c) => (
        <li key={c.key} className="flex flex-wrap items-center gap-2 rounded-lg border border-accent-gold/30 bg-accent-gold/5 px-3 py-2">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-text-base">{t("plan.templateChanged", { name: c.name })}</p>
            <p className="text-xs text-text-faint">{t(c.count === 1 ? "plan.templateUpdateHintOne" : "plan.templateUpdateHint", { count: c.count })}</p>
          </div>
          <button type="button" disabled={disabled || !ready} onClick={() => onChange(updateFromTemplate(enemies, c.isCopy, c.templateFor, c.stamp))}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-accent-gold/40 px-3 text-sm text-accent-gold hover:bg-accent-gold/10 disabled:opacity-50">
            <RefreshCw size={14} aria-hidden="true" />
            {t("plan.templateUpdate")}
          </button>
        </li>
      ))}
    </ul>
  );
}
