"use client";

import { useEffect, useRef, useState } from "react";
import { Skull } from "lucide-react";
import { useT } from "@/lib/i18n";
import type { EncounterEnemy, SessionEncounter } from "@/lib/schemas/session";
import type { SessionContent } from "@/hooks/useSessionContent";
import { useCreatures } from "@/hooks/useCreatures";
import { AutoTextarea } from "@/components/ui/auto-textarea";
import { EnemyList } from "../cards/enemy-list";
import { EnemyTemplateActions } from "../cards/enemy-template-actions";
import { EnemyPickDialog } from "./enemy-pick-dialog";
import { EnemyTemplateUpdates } from "./enemy-template-updates";
import { labelClass } from "./scene-form";

interface SceneCombatTabProps {
  campaignId: number;
  encounter: SessionEncounter;
  index: number;
  content: SessionContent;
  disabled: boolean;
  /** A dialog opens or closes over the panel (the planning view's focus trap steps aside). */
  onDialog: (open: boolean) => void;
}

/** A scene's combat in prep: tactics, loot and enemies, from the stash or bestiary too. */
export function SceneCombatTab({ campaignId, encounter: e, index, content, disabled, onDialog }: SceneCombatTabProps) {
  const { t } = useT();
  const { data: bestiary } = useCreatures();
  const [picking, setPicking] = useState(false);
  const area = "w-full rounded-lg border border-border bg-bg-base px-3 py-2 text-sm text-text-base focus:border-accent-red focus:outline-none disabled:opacity-50";
  const setEnemies = (enemies: EncounterEnemy[]) => content.updateEncounter(index, { enemies });

  // "Save as template" links the enemy when the stash answers: by then the
  // DM may have typed on, so the link goes into the session as it is then.
  const latest = useRef({ enemies: e.enemies, content });
  useEffect(() => {
    latest.current = { enemies: e.enemies, content };
  });
  function link(at: number, name: string, patch: Partial<EncounterEnemy>) {
    const { enemies, content: now } = latest.current;
    const i = enemies[at]?.name === name ? at : enemies.findIndex((x) => x.name === name && !x.templateId);
    if (i < 0) return;
    now.updateEncounter(index, { enemies: enemies.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  }
  // The panel may close with a dialog open (the scene removed): the planning view's trap comes back.
  useEffect(() => () => onDialog(false), [onDialog]);
  const openPick = (open: boolean) => {
    setPicking(open);
    onDialog(open);
  };

  return (
    <div className="flex flex-col gap-4">
      <label className={labelClass}>
        {t("plan.tactics")}
        <AutoTextarea rows={2} value={e.tactics} disabled={disabled} className={area}
          onChange={(ev) => content.updateEncounter(index, { tactics: ev.target.value })} placeholder={t("sessionCard.encounter.tacticsPlaceholder")} />
      </label>
      <label className={labelClass}>
        {t("plan.loot")}
        <AutoTextarea rows={1} value={e.loot} disabled={disabled} className={area}
          onChange={(ev) => content.updateEncounter(index, { loot: ev.target.value })} placeholder={t("sessionCard.encounter.lootPlaceholder")} />
      </label>
      {e.status === "planned" && <EnemyTemplateUpdates campaignId={campaignId} enemies={e.enemies} disabled={disabled} onChange={setEnemies} />}
      {e.enemies.length === 0 && <p className="text-sm text-text-faint">{t("plan.noEnemies")}</p>}
      <EnemyList enemies={e.enemies} mode="prep" disabled={disabled} onChange={setEnemies}
        renderExtra={(enemy, i) => (
          <EnemyTemplateActions campaignId={campaignId} enemy={enemy} disabled={disabled} onDialog={onDialog}
            onLinked={(patch) => link(i, enemy.name, patch)} />
        )} />
      {!disabled && (
        <div className="flex flex-wrap gap-2 border-t border-border pt-4">
          <button type="button" onClick={() => openPick(true)}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-accent-gold px-3 text-sm font-semibold text-bg-base hover:bg-accent-gold/85">
            <Skull size={15} aria-hidden="true" />
            {t((bestiary?.creatures.length ?? 0) > 0 ? "plan.fromStashOrBestiary" : "plan.addFromStash")}
          </button>
        </div>
      )}
      {picking && (
        <EnemyPickDialog campaignId={campaignId} encounterName={e.name} existing={e.enemies} onClose={() => openPick(false)}
          onAdd={(added) => {
            setEnemies([...e.enemies, ...added]);
            openPick(false);
          }} />
      )}
    </div>
  );
}
