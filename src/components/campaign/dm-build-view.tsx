"use client";

import { useState } from "react";
import { useT, tAttr, tSkill } from "@/lib/i18n";
import type { CampaignCharacter } from "@/lib/db/queries/campaigns";
import {
  ATTRIBUTE_NAMES,
  getModifier,
  getSkillsForAttribute,
} from "@/lib/domain/attributes";
import { computeBonusSources } from "@/lib/domain/bonus-calc";
import { DmBuildBonusBadges } from "./dm-build-bonus-badges";
import { DmBuildGear } from "./dm-build-gear";

interface DmBuildViewProps {
  char: CampaignCharacter;
  onAction: (action: Record<string, unknown>) => void;
  isPending: boolean;
}

export function DmBuildView({ char, onAction, isPending }: DmBuildViewProps) {
  const { data } = char;
  const { t, locale } = useT();
  const [editing, setEditing] = useState(false);
  // While editing: how much the DM raised (+) or lowered (-) each stat. Saved
  // as deltas (adjustStats): only the stats the DM changed are touched, values
  // bought with XP above the creation cap stay, and an XP purchase made while
  // the DM edits is kept.
  const [attrDeltas, setAttrDeltas] = useState<Record<string, number>>({});
  const [skillDeltas, setSkillDeltas] = useState<Record<string, number>>({});

  const attrBase = (name: string): number => (data.attributes as Record<string, number>)[name] ?? 0;
  const skillBase = (name: string): number => (data.skills as Record<string, number>)[name] ?? 0;

  function startEditing() {
    setAttrDeltas({});
    setSkillDeltas({});
    setEditing(true);
  }

  function saveStats() {
    const changed = (m: Record<string, number>) => Object.fromEntries(Object.entries(m).filter(([, d]) => d !== 0));
    const attributes = changed(attrDeltas);
    const skills = changed(skillDeltas);
    if (Object.keys(attributes).length > 0 || Object.keys(skills).length > 0) {
      onAction({ action: "adjustStats", characterId: char.id, attributes, skills });
    }
    setEditing(false);
  }

  /** One step for a stat: never below 0 (the shown value is the stored one plus the delta). */
  const step = (deltas: Record<string, number>, name: string, base: number, dir: 1 | -1): Record<string, number> => {
    const delta = deltas[name] ?? 0;
    if (dir === -1 && base + delta <= 0) return deltas;
    return { ...deltas, [name]: delta + dir };
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-semibold text-text-muted">{t("dmBuild.title")}</h4>
        {editing ? (
          <div className="flex gap-2">
            <button
              onClick={saveStats}
              disabled={isPending}
              className="rounded bg-accent-gold/20 px-2 py-0.5 text-xs text-accent-gold hover:bg-accent-gold/30 disabled:opacity-50"
            >
              {t("dmBuild.save")}
            </button>
            <button
              onClick={() => setEditing(false)}
              className="rounded bg-bg-base px-2 py-0.5 text-xs text-text-faint hover:text-text-base"
            >
              {t("dmBuild.cancel")}
            </button>
          </div>
        ) : (
          <button
            onClick={startEditing}
            className="rounded bg-bg-base px-2 py-0.5 text-xs text-text-faint hover:text-text-base"
          >
            {t("dmBuild.edit")}
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2">
        {ATTRIBUTE_NAMES.map((attrName) => {
          const distributed = attrBase(attrName) + (editing ? attrDeltas[attrName] ?? 0 : 0);
          const bonus = computeBonusSources(attrName, distributed, data);
          const mod = getModifier(bonus.total);
          const skills = getSkillsForAttribute(attrName);
          const attrLabel = tAttr(attrName, locale);

          return (
            <div key={attrName} className="rounded border border-border bg-bg-base p-2 space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-text-base">{attrLabel}</span>
                <div className="flex items-center gap-1.5">
                  {editing ? (
                    <div className="flex items-center gap-0.5">
                      <button
                        onClick={() => setAttrDeltas((prev) => step(prev, attrName, attrBase(attrName), -1))}
                        disabled={distributed <= 0}
                        aria-label={`${t("common.decrease")} ${attrLabel}`}
                        className="w-7 h-7 pointer-coarse:w-10 pointer-coarse:h-10 pointer-coarse:text-sm rounded bg-bg-surface text-[10px] text-text-faint hover:text-text-base flex items-center justify-center disabled:opacity-30"
                      >
                        −
                      </button>
                      <span className="text-xs font-mono text-accent-gold w-4 text-center">{distributed}</span>
                      <button
                        onClick={() => setAttrDeltas((prev) => step(prev, attrName, attrBase(attrName), 1))}
                        aria-label={`${t("common.increase")} ${attrLabel}`}
                        className="w-7 h-7 pointer-coarse:w-10 pointer-coarse:h-10 pointer-coarse:text-sm rounded bg-bg-surface text-[10px] text-text-faint hover:text-text-base flex items-center justify-center disabled:opacity-30"
                      >
                        +
                      </button>
                    </div>
                  ) : (
                    <span className="text-xs font-mono text-accent-gold">{bonus.total}</span>
                  )}
                  <span className="text-[10px] text-text-faint">(+{mod})</span>
                </div>
              </div>
              {!editing && (bonus.race !== 0 || bonus.class !== 0 || bonus.religion !== 0 || bonus.void !== 0 || bonus.equipmentItems.length > 0) && (
                <DmBuildBonusBadges bonus={bonus} />
              )}
              {skills.length > 0 && (
                <div className="space-y-0.5 mt-1">
                  {skills.map((skill) => {
                    const skillDist = skillBase(skill) + (editing ? skillDeltas[skill] ?? 0 : 0);
                    const skillBonus = computeBonusSources(skill, skillDist, data);
                    const skillLabel = tSkill(skill, locale);
                    return (
                      <div key={skill} className="flex items-center justify-between">
                        <span className="text-[10px] text-text-muted">
                          {skillLabel}
                          {skillBonus.void !== 0 && (
                            <span className="ml-1 text-[9px] text-accent-purple">
                              {t("void.bonusSource")} {skillBonus.void > 0 ? "+" : ""}{skillBonus.void}
                            </span>
                          )}
                          {/* Utrustningsbonus per föremål på skill-nivå */}
                          {skillBonus.equipmentItems.map((it, j) => (
                            <span key={j} className={`ml-1 text-[9px] ${it.value > 0 ? "text-accent-green" : "text-accent-red"}`}>
                              {it.kind === "weapon" ? "⚔" : it.kind === "misc" ? "💍" : "🛡"} {it.value > 0 ? "+" : ""}{it.value}
                            </span>
                          ))}
                        </span>
                        {editing ? (
                          <div className="flex items-center gap-0.5">
                            <button
                              onClick={() => setSkillDeltas((prev) => step(prev, skill, skillBase(skill), -1))}
                              disabled={skillDist <= 0}
                              aria-label={`${t("common.decrease")} ${skillLabel}`}
                              className="w-6 h-6 pointer-coarse:w-9 pointer-coarse:h-9 pointer-coarse:text-xs rounded bg-bg-surface text-[9px] text-text-faint hover:text-text-base flex items-center justify-center disabled:opacity-30"
                            >
                              −
                            </button>
                            <span className="text-[10px] font-mono text-text-base w-3 text-center">{skillDist}</span>
                            <button
                              onClick={() => setSkillDeltas((prev) => step(prev, skill, skillBase(skill), 1))}
                              aria-label={`${t("common.increase")} ${skillLabel}`}
                              className="w-6 h-6 pointer-coarse:w-9 pointer-coarse:h-9 pointer-coarse:text-xs rounded bg-bg-surface text-[9px] text-text-faint hover:text-text-base flex items-center justify-center disabled:opacity-30"
                            >
                              +
                            </button>
                          </div>
                        ) : (
                          <span className={`text-[10px] font-mono ${skillBonus.total > 0 ? "text-text-base" : "text-text-faint"}`}>
                            {skillBonus.total}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <DmBuildGear char={char} onAction={onAction} isPending={isPending} />
    </div>
  );
}
