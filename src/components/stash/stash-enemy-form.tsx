"use client";

import { useState } from "react";
import { useT, type TranslationKey } from "@/lib/i18n";
import { StashEnemySchema, type StashEnemy } from "@/lib/schemas/stash";
import { AutoTextarea } from "@/components/ui/auto-textarea";
import { StashEnemyCreaturePick } from "./stash-enemy-creature-pick";

interface StashEnemyFormProps {
  initial?: StashEnemy;
  submitLabel: string;
  isPending: boolean;
  /** Offer "Start from a creature in the bestiary" (a new template). */
  fromCreature?: boolean;
  /** Focus the name at once (the stash page); a dialog moves focus itself, to the field marked data-autofocus. */
  autoFocusName?: boolean;
  onSubmit: (data: StashEnemy) => void;
  onCancel: () => void;
}

const field = "min-h-11 w-full rounded-lg border border-border bg-bg-base px-3 text-sm text-text-base focus:border-accent-gold focus:outline-none";

type TextKey = "role" | "disposition" | "weapon" | "armor" | "atkBonus" | "dmg";
const TEXT_FIELDS: { key: TextKey; label: TranslationKey }[] = [
  { key: "role", label: "sessionCard.encounter.enemyRole" },
  { key: "disposition", label: "stash.enemyDisposition" },
  { key: "weapon", label: "sessionCard.encounter.enemyWeapon" },
  { key: "armor", label: "sessionCard.encounter.enemyArmor" },
  { key: "atkBonus", label: "sessionCard.encounter.enemyAtk" },
  { key: "dmg", label: "sessionCard.encounter.enemyDmg" },
];

const EMPTY = StashEnemySchema.omit({ name: true }).parse({});

/** An enemy template: the fields of an enemy in an encounter, without HP and status. */
export function StashEnemyForm({ initial, submitLabel, isPending, fromCreature, autoFocusName = true, onSubmit, onCancel }: StashEnemyFormProps) {
  const { t } = useT();
  const [value, setValue] = useState<StashEnemy>(initial ?? { ...EMPTY, name: "" });
  const set = (patch: Partial<StashEnemy>) => setValue((v) => ({ ...v, ...patch }));
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (value.name.trim()) onSubmit({ ...value, name: value.name.trim() });
      }}
    >
      {fromCreature && <StashEnemyCreaturePick onPick={setValue} />}
      <label className="flex flex-col gap-1.5 text-xs text-text-muted">
        {t("stash.namePlaceholder")}
        <input value={value.name} onChange={(e) => set({ name: e.target.value })} autoFocus={autoFocusName} data-autofocus maxLength={200} className={`${field} font-display text-lg`} />
      </label>
      <div className="grid grid-cols-2 gap-3">
        {TEXT_FIELDS.map(({ key, label }) => (
          <label key={key} className="flex min-w-0 flex-col gap-1.5 text-xs text-text-muted">
            {t(label)}
            <input value={value[key]} onChange={(e) => set({ [key]: e.target.value })} maxLength={200} className={field} />
          </label>
        ))}
        <label className="flex min-w-0 flex-col gap-1.5 text-xs text-text-muted">
          {t("encounter.maxHp")}
          <input
            type="number"
            min={0}
            inputMode="numeric"
            value={value.maxHp}
            onChange={(e) => set({ maxHp: Math.max(0, Math.trunc(Number(e.target.value) || 0)) })}
            className={field}
          />
        </label>
      </div>
      <label className="flex flex-col gap-1.5 text-xs text-text-muted">
        {t("sessionCard.notesLabel")}
        <AutoTextarea rows={4} value={value.notes} onChange={(e) => set({ notes: e.target.value })} className={`${field} py-2`} />
      </label>
      <p className="text-xs text-text-faint">{t("stash.enemyFromCombat")}</p>
      <div className="flex gap-2">
        <button type="submit" disabled={isPending || !value.name.trim()} className="min-h-10 rounded-lg bg-accent-gold px-4 text-sm font-semibold text-bg-base disabled:opacity-50">
          {submitLabel}
        </button>
        <button type="button" onClick={onCancel} className="min-h-10 rounded-lg border border-border px-4 text-sm text-text-muted">
          {t("common.cancel")}
        </button>
      </div>
    </form>
  );
}
