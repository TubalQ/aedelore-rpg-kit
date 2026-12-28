"use client";

import type { CharacterData } from "@/lib/schemas/character";
import { getModifier } from "@/lib/domain/attributes";
import { computeBonusSources } from "@/lib/domain/bonus-calc";
import { equipmentIcon, fmtSigned } from "@/lib/character/attribute-points";
import type { StatStepper } from "@/hooks/useAttributePoints";
import { useT, tSkill } from "@/lib/i18n";
import { DiceRollInline } from "./dice-roll-inline";

/** One skill under its attribute: equipment bonuses, modifier, roll, and "-" and "+". */
export function AttributeSkillRow({ skill, data, step }: { skill: string; data: CharacterData; step: StatStepper }) {
  const { t, locale } = useT();
  const skillSources = computeBonusSources(skill, step.value, data);
  const skillMod = getModifier(skillSources.total);

  return (
    <div className="flex items-center justify-between text-xs">
      <span className="text-text-faint">
        {tSkill(skill, locale)}
        {/* The Void corruption stages reached so far count into the skill too. */}
        {skillSources.void !== 0 && (
          <span className="ml-1.5 text-[10px] text-accent-purple">
            {t("void.bonusSource")} {fmtSigned(skillSources.void)}
          </span>
        )}
        {/* Utrustningsbonus per föremål - syntes inte alls på skill-rader förr */}
        {skillSources.equipmentItems.map((it, j) => (
          <span key={j} className={`ml-1.5 text-[10px] ${it.value > 0 ? "text-accent-green/70" : "text-accent-red/70"}`}>
            {equipmentIcon(it.kind)} {fmtSigned(it.value)}
          </span>
        ))}
      </span>
      <div className="flex items-center gap-1">
        <span className="text-[10px] text-text-faint">+{skillMod}</span>
        <DiceRollInline modifier={skillMod} />
        <button
          onClick={step.onMinus}
          disabled={step.minusDisabled}
          aria-label={`${t("common.decrease")} ${tSkill(skill, locale)}`}
          className="w-4 h-4 pointer-coarse:w-9 pointer-coarse:h-9 pointer-coarse:text-sm rounded bg-bg-surface text-text-muted text-[10px] disabled:opacity-30"
        >
          −
        </button>
        <span className="w-5 text-center font-mono text-text-base">{skillSources.total}</span>
        <button
          onClick={step.onPlus}
          disabled={step.plusDisabled}
          aria-label={`${t("common.increase")} ${tSkill(skill, locale)}`}
          className="w-4 h-4 pointer-coarse:w-9 pointer-coarse:h-9 pointer-coarse:text-sm rounded bg-bg-surface text-text-muted text-[10px] disabled:opacity-30"
        >
          +
        </button>
      </div>
    </div>
  );
}
