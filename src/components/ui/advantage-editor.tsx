"use client";

import { X } from "lucide-react";
import { ATTRIBUTE_NAMES, SKILL_NAMES } from "@/lib/domain/attributes";
import { parseAdvantages, serializeAdvantages, type AdvEntry } from "@/lib/domain/modifier-text";
import { useT } from "@/lib/i18n";
import { SELECT_CLS, type SelectProps } from "./equipment-select-parts";
import { StatNameSelect } from "./stat-name-select";

/**
 * Fördel = stat (rullista) + styrka (+1…+5), lagrad läsbart som "+3 Stealth".
 * Ingenting parsar advantage maskinellt (ren visning för spelaren), men
 * formatet speglar bonus-syntaxen. Äldre fritext som inte matchar visas som
 * redigerbar text i stället för att skrivas över.
 */
export function AdvantageEditor({ value, disabled, onChange }: SelectProps) {
  const { t } = useT();
  const { entries, unparseable } = parseAdvantages(value);

  if (unparseable) {
    return (
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        className={`${SELECT_CLS} w-full`}
        placeholder={t("sessionCard.equipment.advantage")} aria-label={t("sessionCard.equipment.advantage")}
      />
    );
  }

  // En ny rad börjar på systemets första attribut (ur speldatan).
  const firstStat = ATTRIBUTE_NAMES[0] ?? SKILL_NAMES[0];

  function updateEntry(i: number, patch: Partial<AdvEntry>) {
    onChange(serializeAdvantages(entries.map((e, j) => (j === i ? { ...e, ...patch } : e))));
  }

  return (
    <div className="space-y-1">
      <span className="text-[10px] text-text-faint">
        {t("sessionCard.equipment.advantage")}
        {/* Förtydligande - fördel förväxlades med stat-bonus (påverkar ej builden) */}
        <span className="ml-1 italic opacity-70">({t("equipSelect.advantageHint")})</span>
      </span>
      {entries.map((e, i) => (
        <div key={i} className="flex items-center gap-1">
          <StatNameSelect
            value={e.stat}
            disabled={disabled}
            onChange={(v) => updateEntry(i, { stat: v })}
            className="flex-1 max-w-48"
            placeholderKey="bonusEditor.selectStat"
            ariaLabel={t("sessionCard.equipment.advantage")}
          />
          <button
            onClick={() => updateEntry(i, { value: Math.max(1, e.value - 1) })}
            disabled={disabled || e.value <= 1}
            aria-label={t("common.decrease")}
            className="w-6 h-6 pointer-coarse:w-9 pointer-coarse:h-9 rounded bg-bg-surface text-xs text-accent-red disabled:opacity-30"
          >
            -
          </button>
          <span className="w-8 text-center font-mono text-xs text-accent-green">+{e.value}</span>
          <button
            onClick={() => updateEntry(i, { value: Math.min(5, e.value + 1) })}
            disabled={disabled || e.value >= 5}
            aria-label={t("common.increase")}
            className="w-6 h-6 pointer-coarse:w-9 pointer-coarse:h-9 rounded bg-bg-surface text-xs text-accent-green disabled:opacity-30"
          >
            +
          </button>
          {!disabled && (
            <button
              onClick={() => onChange(serializeAdvantages(entries.filter((_, j) => j !== i)))}
              aria-label={t("common.remove")}
              className="p-2 -m-2 text-accent-red hover:text-accent-red"
            >
              <X size={14} />
            </button>
          )}
        </div>
      ))}
      {!disabled && firstStat && (
        <button
          onClick={() => onChange(serializeAdvantages([...entries, { value: 1, stat: firstStat }]))}
          className="text-[10px] text-accent-green/80 hover:text-accent-green"
        >
          {t("equipSelect.addAdvantage")}
        </button>
      )}
    </div>
  );
}
