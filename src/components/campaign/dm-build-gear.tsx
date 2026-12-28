"use client";

import { useT } from "@/lib/i18n";
import type { CampaignCharacter } from "@/lib/db/queries/campaigns";
import { weaponDamageBonus } from "@/lib/domain/weapon-text";

interface DmBuildGearProps {
  char: CampaignCharacter;
  onAction: (action: Record<string, unknown>) => void;
  isPending: boolean;
}

/** The DM build view's gear summary: DM equipment with its HP, equipped weapons and chosen spells. */
export function DmBuildGear({ char, onAction, isPending }: DmBuildGearProps) {
  const { data } = char;
  const { t } = useT();
  const spells = data.spells.filter((s) => s.selected);

  return (
    <>
      {data.dmEquipment.length > 0 && (
        <div className="space-y-1">
          <span className="text-[10px] text-text-faint font-semibold">{t("dmBuild.dmEquipment")}</span>
          <div className="flex flex-wrap gap-1">
            {data.dmEquipment.map((eq, i) => {
              const hasHp = eq.maxHp !== undefined && eq.maxHp > 0;
              const eqHp = eq.hp ?? 0;
              const eqMaxHp = eq.maxHp ?? 0;
              return (
                <div key={i} className="flex items-center gap-1 rounded bg-bg-base border border-border/50 px-1.5 py-0.5">
                  <span className="text-[10px] text-text-muted">{eq.name}</span>
                  {hasHp && (
                    <div className="flex items-center gap-0.5">
                      <button
                        onClick={() => onAction({ action: "updateEquipmentHp", characterId: char.id, equipmentIndex: i, stashId: eq.stashId, name: eq.name, hp: Math.max(0, eqHp - 1) })}
                        disabled={isPending || eqHp <= 0}
                        aria-label={`${t("common.decrease")} HP ${eq.name}`}
                        className="w-5 h-5 pointer-coarse:w-9 pointer-coarse:h-9 pointer-coarse:text-xs rounded bg-bg-surface text-[9px] text-accent-red hover:bg-accent-red/10 flex items-center justify-center disabled:opacity-30"
                      >
                        −
                      </button>
                      <span className={`text-[10px] font-mono ${eqHp <= 0 ? "text-accent-red" : "text-text-base"}`}>
                        {eqHp}/{eqMaxHp}
                      </span>
                      <button
                        onClick={() => onAction({ action: "updateEquipmentHp", characterId: char.id, equipmentIndex: i, stashId: eq.stashId, name: eq.name, hp: Math.min(eqMaxHp, eqHp + 1) })}
                        disabled={isPending || eqHp >= eqMaxHp}
                        aria-label={`${t("common.increase")} HP ${eq.name}`}
                        className="w-5 h-5 pointer-coarse:w-9 pointer-coarse:h-9 pointer-coarse:text-xs rounded bg-bg-surface text-[9px] text-accent-green hover:bg-accent-green/10 flex items-center justify-center disabled:opacity-30"
                      >
                        +
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {data.equippedWeapons.length > 0 && (
        <div className="space-y-1">
          <span className="text-[10px] text-text-faint font-semibold">{t("dmBuild.equippedWeapons")}</span>
          <div className="flex flex-wrap gap-1">
            {data.equippedWeapons.map((w, i) => {
              const stats = weaponDamageBonus(w);
              return (
                <span key={i} className="rounded bg-bg-base border border-border/50 px-1.5 py-0.5 text-[10px] text-text-muted">
                  {stats ? `${w.name} (${stats})` : w.name}
                </span>
              );
            })}
          </div>
        </div>
      )}

      {spells.length > 0 && (
        <div className="space-y-1">
          <span className="text-[10px] text-text-faint font-semibold">{t("dmBuild.spells")}</span>
          <div className="flex flex-wrap gap-1">
            {spells.map((s, i) => (
              <span key={i} className="rounded bg-bg-base border border-border/50 px-1.5 py-0.5 text-[10px] text-text-muted">
                {s.name}
              </span>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
