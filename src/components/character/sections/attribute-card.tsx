"use client";

import { ChevronRight } from "lucide-react";
import type { CharacterData } from "@/lib/schemas/character";
import { getSkillsForAttribute, getModifier, type Attribute } from "@/lib/domain/attributes";
import { computeBonusSources } from "@/lib/domain/bonus-calc";
import { equipmentIcon, fmtSigned } from "@/lib/character/attribute-points";
import type { AttributePoints } from "@/hooks/useAttributePoints";
import { useT, tAttr } from "@/lib/i18n";
import { DiceRollInline } from "./dice-roll-inline";
import { AttributeSkillRow } from "./attribute-skill-row";

interface AttributeCardProps {
  attr: Attribute;
  data: CharacterData;
  points: AttributePoints;
  isExpanded: boolean;
  onToggle: () => void;
}

/** One attribute: its total and modifier, where the bonuses come from, and its skills. */
export function AttributeCard({ attr, data, points, isExpanded, onToggle }: AttributeCardProps) {
  const { t, locale } = useT();
  const step = points.stepper("attributes", attr);
  const sources = computeBonusSources(attr, step.value, data);
  const modifier = getModifier(sources.total);
  const skills = getSkillsForAttribute(attr);

  return (
    <div className="rounded border border-border/50 bg-bg-base p-3 space-y-2">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={isExpanded}
          className="flex items-center gap-1 text-sm font-semibold text-accent-gold hover:text-accent-gold/80 text-left"
        >
          <ChevronRight size={14} aria-hidden className="shrink-0 transition-transform" style={{ transform: isExpanded ? "rotate(90deg)" : "none" }} />
          {tAttr(attr, locale)}
        </button>
        <div className="flex items-center gap-1.5">
          <span className="text-xs text-text-faint">
            mod +{modifier}
          </span>
          <DiceRollInline modifier={modifier} />
          <div className="flex items-center gap-0.5">
            <button
              onClick={step.onMinus}
              disabled={step.minusDisabled}
              aria-label={`${t("common.decrease")} ${tAttr(attr, locale)}`}
              className="w-5 h-5 pointer-coarse:w-10 pointer-coarse:h-10 pointer-coarse:text-base rounded bg-bg-surface text-text-muted text-xs disabled:opacity-30"
            >
              −
            </button>
            <span className="w-6 text-center font-mono text-sm text-text-base">{sources.total}</span>
            <button
              onClick={step.onPlus}
              disabled={step.plusDisabled}
              aria-label={`${t("common.increase")} ${tAttr(attr, locale)}`}
              className="w-5 h-5 pointer-coarse:w-10 pointer-coarse:h-10 pointer-coarse:text-base rounded bg-bg-surface text-text-muted text-xs disabled:opacity-30"
            >
              +
            </button>
          </div>
        </div>
      </div>

      {isExpanded && (sources.race !== 0 || sources.class !== 0 || sources.religion !== 0 || sources.void !== 0 || sources.equipment !== 0) && (
        <div className="text-[10px] text-text-faint flex gap-2 flex-wrap">
          {sources.race !== 0 && <span>{t("raceClass.race")} {fmtSigned(sources.race)}</span>}
          {sources.class !== 0 && <span>{t("raceClass.class")} {fmtSigned(sources.class)}</span>}
          {sources.religion !== 0 && <span>{t("raceClass.religion")} {fmtSigned(sources.religion)}</span>}
          {sources.void !== 0 && <span className="text-accent-purple">{t("void.bonusSource")} {fmtSigned(sources.void)}</span>}
          {/* Per föremål ("Svärd +1") i stället för klumpsumma - och även negativa syns */}
          {sources.equipmentItems.map((it, j) => (
            <span key={j} className={it.value > 0 ? "text-accent-green/70" : "text-accent-red/70"}>
              {equipmentIcon(it.kind)} {it.name} {fmtSigned(it.value)}
            </span>
          ))}
          <span>{t("attributes.distributed")} +{sources.distributed}</span>
        </div>
      )}

      {skills.length > 0 && (
        <div className="space-y-1 pl-2 border-l border-border/30">
          {skills.map((skill) => (
            <AttributeSkillRow key={skill} skill={skill} data={data} step={points.stepper("skills", skill)} />
          ))}
        </div>
      )}
    </div>
  );
}
