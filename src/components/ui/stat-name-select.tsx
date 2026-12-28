"use client";

import { ATTRIBUTE_NAMES, SKILL_NAMES } from "@/lib/domain/attributes";
import { useT, tAttr, tSkill } from "@/lib/i18n";
import { normalizeStatName } from "@/lib/i18n/game-terms";
import { LegacyOption, SELECT_CLS, type SelectProps } from "./equipment-select-parts";

/** Attribut/färdighet ur rullista - kanoniskt engelskt namn lagras. */
export function StatNameSelect({ value, disabled, onChange, className = "", placeholderKey = "bonusEditor.selectStat", ariaLabel }: SelectProps & { placeholderKey?: "bonusEditor.selectStat" | "equipSelect.none"; ariaLabel?: string }) {
  const { t, locale } = useT();
  const canonical = value ? normalizeStatName(value) ?? value : "";
  const known: string[] = [...ATTRIBUTE_NAMES, ...SKILL_NAMES];
  return (
    <select value={canonical} onChange={(e) => onChange(e.target.value)} disabled={disabled} aria-label={ariaLabel} className={`${SELECT_CLS} ${className}`}>
      <option value="">{t(placeholderKey)}</option>
      <LegacyOption value={canonical} known={known} />
      <optgroup label={t("bonusEditor.attributes")}>
        {ATTRIBUTE_NAMES.map((a) => (
          <option key={a} value={a}>{tAttr(a, locale)}</option>
        ))}
      </optgroup>
      <optgroup label={t("bonusEditor.skills")}>
        {SKILL_NAMES.map((s) => (
          <option key={s} value={s}>{tSkill(s, locale)}</option>
        ))}
      </optgroup>
    </select>
  );
}
