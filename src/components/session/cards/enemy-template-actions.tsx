"use client";

import { useId, useState } from "react";
import { BookmarkPlus } from "lucide-react";
import { useT } from "@/lib/i18n";
import type { EncounterEnemy } from "@/lib/schemas/session";
import { localizeCreature } from "@/lib/domain/creatures";
import { enemyToTemplate } from "@/lib/session/enemy-template";
import { useCreateStashEntry } from "@/hooks/useStash";
import { useEnemySources } from "@/hooks/useEnemySources";
import { StashEnemyForm } from "@/components/stash/stash-enemy-form";
import { PlanDialog } from "../plan/plan-dialog";

interface EnemyTemplateActionsProps {
  campaignId: number;
  enemy: EncounterEnemy;
  disabled: boolean;
  /** The enemy now remembers the template it was saved as. */
  onLinked: (link: { templateId: number; templateAt: string }) => void;
  /** A dialog opens or closes (the planning view's own focus trap steps aside). */
  onDialog: (open: boolean) => void;
}

/**
 * Under an enemy in prep: where it came from (a campaign template or a
 * bestiary creature), or "Save as template", which puts its fields (without
 * HP, status and a copy's number) in the stash as a new enemy template.
 */
export function EnemyTemplateActions({ campaignId, enemy, disabled, onLinked, onDialog }: EnemyTemplateActionsProps) {
  const { t, locale } = useT();
  const { templates, bestiary } = useEnemySources(campaignId);
  const create = useCreateStashEntry(campaignId);
  const [open, setOpen] = useState(false);
  const needsNameId = useId();
  const toggle = (next: boolean) => {
    setOpen(next);
    onDialog(next);
  };

  const template = enemy.templateId ? templates.find((x) => x.id === enemy.templateId) : undefined;
  const stored = !template && enemy.creature ? bestiary?.creatures.find((c) => c.slug === enemy.creature) : undefined;
  const creature = stored && localizeCreature(stored, locale, bestiary ?? {});
  // A copy of a campaign template already has one; a free enemy and a copy
  // from the bestiary can be saved as the campaign's own template.
  if (template) {
    return <p className="mt-0.5 text-[10px] text-text-faint">{t("plan.fromTemplate", { name: template.data.name })}</p>;
  }
  const initial = enemyToTemplate(enemy);
  if (disabled) {
    return creature ? <p className="mt-0.5 text-[10px] text-text-faint">{t("plan.fromCreature", { name: creature.name })}</p> : null;
  }

  return (
    <>
      {creature && <p className="mt-0.5 text-[10px] text-text-faint">{t("plan.fromCreature", { name: creature.name })}</p>}
      <button type="button" onClick={() => toggle(true)} disabled={!initial}
        aria-describedby={initial ? undefined : needsNameId}
        className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-text-muted hover:text-accent-gold disabled:opacity-50 disabled:hover:text-text-muted pointer-coarse:min-h-11">
        <BookmarkPlus size={12} aria-hidden="true" />
        {t("plan.saveAsTemplate")}
      </button>
      {!initial && <p id={needsNameId} className="text-[10px] text-text-faint">{t("plan.saveAsTemplateNeedsName")}</p>}
      {open && initial && (
        <PlanDialog title={t("plan.saveAsTemplateTitle")} subtitle={t("plan.saveAsTemplateHint")} onClose={() => toggle(false)}>
          <StashEnemyForm
            initial={initial}
            autoFocusName={false}
            submitLabel={t("stash.addToStash")}
            isPending={create.isPending}
            onSubmit={(data) =>
              create.mutate(
                { kind: "enemy", data },
                {
                  onSuccess: (row) => {
                    onLinked({ templateId: row.id, templateAt: row.updatedAt });
                    toggle(false);
                  },
                },
              )
            }
            onCancel={() => toggle(false)}
          />
        </PlanDialog>
      )}
    </>
  );
}
