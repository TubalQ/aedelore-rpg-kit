"use client";

import { X } from "lucide-react";
import { penaltySkills } from "@/lib/domain/armor";
import { parsePenalties, penaltyOptionFor, serializePenalties, type PenaltyEntry } from "@/lib/domain/modifier-text";
import { useT, tSkill } from "@/lib/i18n";
import { SELECT_CLS, type SelectProps } from "./equipment-select-parts";

/**
 * Bygger arms nackdelssträng i det STRUKTURERADE formatet "-1 Stl, -1 Acro"
 * som aggregateDisadvantages parsar - fritext här bröt AC-panelens straffsummering.
 */
export function DisadvantageEditor({ value, disabled, onChange }: SelectProps) {
  const { t, locale } = useT();
  const { entries, unparseable } = parsePenalties(value);
  const options = penaltySkills();
  const optionFor = (token: string) => penaltyOptionFor(options, token);

  // Äldre fritext som inte följer formatet ("Dexterity checks") - rör inte,
  // visa som redigerbar text så datat inte korrumperas.
  if (unparseable) {
    return (
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        className={`${SELECT_CLS} w-full`}
        placeholder={t("sessionCard.equipment.disadvantage")} aria-label={t("sessionCard.equipment.disadvantage")}
      />
    );
  }

  function updateEntry(i: number, patch: Partial<PenaltyEntry>) {
    onChange(serializePenalties(entries.map((e, j) => (j === i ? { ...e, ...patch } : e))));
  }

  return (
    <div className="space-y-1">
      <span className="text-[10px] text-text-faint">{t("sessionCard.equipment.disadvantage")}</span>
      {entries.map((e, i) => (
        <div key={i} className="flex items-center gap-1">
          <select
            value={optionFor(e.token)?.token ?? e.token}
            onChange={(ev) => updateEntry(i, { token: ev.target.value })}
            disabled={disabled}
            aria-label={t("sessionCard.equipment.disadvantage")}
            className={`${SELECT_CLS} flex-1 max-w-44`}
          >
            {!optionFor(e.token) && (
              <option value={e.token}>{e.token} (?)</option>
            )}
            {options.map((p) => (
              <option key={p.token} value={p.token}>
                {tSkill(p.skill, locale)}
              </option>
            ))}
          </select>
          <button
            onClick={() => updateEntry(i, { value: Math.max(-5, e.value - 1) })}
            disabled={disabled || e.value <= -5}
            aria-label={t("common.decrease")}
            className="w-6 h-6 pointer-coarse:w-9 pointer-coarse:h-9 rounded bg-bg-surface text-xs text-accent-red disabled:opacity-30"
          >
            -
          </button>
          <span className="w-8 text-center font-mono text-xs text-accent-red">{e.value}</span>
          <button
            onClick={() => updateEntry(i, { value: Math.min(-1, e.value + 1) })}
            disabled={disabled || e.value >= -1}
            aria-label={t("common.increase")}
            className="w-6 h-6 pointer-coarse:w-9 pointer-coarse:h-9 rounded bg-bg-surface text-xs text-accent-green disabled:opacity-30"
          >
            +
          </button>
          {!disabled && (
            <button
              onClick={() => onChange(serializePenalties(entries.filter((_, j) => j !== i)))}
              aria-label={t("common.remove")}
              className="p-2 -m-2 text-accent-red hover:text-accent-red"
            >
              <X size={14} />
            </button>
          )}
        </div>
      ))}
      {!disabled && options.length > 0 && (
        <button
          onClick={() => onChange(serializePenalties([...entries, { value: -1, token: options[0].token }]))}
          className="text-[10px] text-text-faint hover:text-text-muted"
        >
          {t("equipSelect.addPenalty")}
        </button>
      )}
    </div>
  );
}
