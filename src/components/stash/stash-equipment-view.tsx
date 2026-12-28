"use client";

import { tAbility, useT } from "@/lib/i18n";
import type { DmEquipment } from "@/lib/schemas/character";

export function Stat({ label, value }: { label: string; value: unknown }) {
  if (value === undefined || value === null || value === "") return null;
  return (
    <div className="flex flex-col gap-0.5 rounded-lg border border-border bg-bg-base px-3 py-2">
      <span className="text-[11px] uppercase tracking-wider text-text-faint">{label}</span>
      <span className="text-base font-semibold text-text-base">{String(value)}</span>
    </div>
  );
}

/** A stash equipment entry's stats, bonuses and special effect. */
export function StashEquipmentView({ eq }: { eq: DmEquipment }) {
  const { t, locale } = useT();
  return (
    <>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label={t("sessionCard.equipment.damage")} value={eq.damage} />
        <Stat label={t("sessionCard.equipment.atk")} value={eq.atkBonus} />
        <Stat label={t("sessionCard.equipment.ability")} value={eq.type === "weapon" && eq.ability ? tAbility(eq.ability, locale) : undefined} />
        <Stat label={t("sessionCard.equipment.range")} value={eq.range} />
        <Stat label={t("sessionCard.equipment.break")} value={eq.breakVal} />
        <Stat label="AC" value={eq.ac} />
        <Stat label="HP" value={eq.maxHp ?? eq.hp} />
      </div>
      {eq.bonuses && eq.bonuses.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {eq.bonuses.map((b, i) => (
            <span key={i} className="rounded-full bg-accent-green/15 px-2.5 py-0.5 text-xs font-medium text-accent-green">
              {b.value > 0 ? `+${b.value}` : b.value} {b.stat}
            </span>
          ))}
        </div>
      )}
      {eq.specialEffect && <p className="text-sm leading-relaxed text-text-muted">{eq.specialEffect}</p>}
    </>
  );
}
