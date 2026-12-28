"use client";

import { ATTRIBUTE_NAMES, isKnownAbility } from "@/lib/domain/attributes";
import { useT, tAbility, tAttr } from "@/lib/i18n";
import { getWearSlots, resolveWearSlot, wearSlotLabel } from "@/lib/domain/wear-slots";
import { LegacyOption, SELECT_CLS, type SelectProps } from "./equipment-select-parts";

export { StatNameSelect } from "./stat-name-select";
export { BaseWeaponSelect, BaseArmorSelect, ShieldSelect } from "./base-item-selects";
export { AdvantageEditor } from "./advantage-editor";
export { DisadvantageEditor } from "./disadvantage-editor";

/**
 * Rullistor för utrustningsfält (DM ska välja, inte skriva fritext):
 * - DiceSelect: skadetärningar (1d6 …)
 * - AtkSelect: attackbonus (−2 … +5, lagras som "+1"-sträng som i vapendatat)
 * - StatNameSelect: attribut/färdighet (kanoniskt namn lagras), i stat-name-select.tsx
 * - AbilitySelect: attributet vars modifierare ett DM-vapen lägger på ATK
 * - BaseWeaponSelect / BaseArmorSelect / ShieldSelect: basföremål ur domändatat
 *   som förifyller stats (redigerbara efteråt), i base-item-selects.tsx
 * - AdvantageEditor och DisadvantageEditor: fördel och nackdel, i
 *   advantage-editor.tsx och disadvantage-editor.tsx
 * - WearSlotSelect: sorten ett övrigt föremål bärs som
 */

// "-" (no damage, as the game data writes it) is the same as none: shown as
// the one "-" option, so the list does not offer "-" twice.
const DICE_VALUES = ["1", "1d4", "1d6", "1d8", "1d10", "1d12", "2d4", "2d6", "2d8", "2d10", "2d12", "3d6"];
const ATK_VALUES = ["-2", "-1", "+0", "+1", "+2", "+3", "+4", "+5"];

export function DiceSelect({ id, value, disabled, onChange, className = "" }: SelectProps) {
  const { t } = useT();
  return (
    <select id={id} value={value === "-" ? "" : value} onChange={(e) => onChange(e.target.value)} disabled={disabled} className={`${SELECT_CLS} ${className}`}>
      <option value="">{t("equipSelect.none")}</option>
      <LegacyOption value={value === "-" ? "" : value} known={DICE_VALUES} />
      {DICE_VALUES.map((d) => (
        <option key={d} value={d}>{d}</option>
      ))}
    </select>
  );
}

export function AtkSelect({ id, value, disabled, onChange, className = "" }: SelectProps) {
  const { t } = useT();
  return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} className={`${SELECT_CLS} ${className}`}>
      <option value="">{t("equipSelect.none")}</option>
      <LegacyOption value={value} known={ATK_VALUES} />
      {ATK_VALUES.map((a) => (
        <option key={a} value={a}>{a}</option>
      ))}
    </select>
  );
}

/**
 * The attribute a DM weapon adds to ATK: none, one of the system's
 * attributes, or a combination like a finesse base weapon's
 * "Strength/Dexterity" (the best of them), which is offered when it is the value.
 */
export function AbilitySelect({ id, value, disabled, onChange, className = "" }: SelectProps) {
  const { t, locale } = useT();
  const extra = value && !ATTRIBUTE_NAMES.includes(value) ? value : "";
  return (
    <select
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      disabled={disabled}
      title={t("sessionCard.equipment.abilityHint")}
      aria-label={t("sessionCard.equipment.ability")}
      className={`${SELECT_CLS} ${className}`}
    >
      <option value="">{t("equipSelect.noAbility")}</option>
      {extra && <option value={extra}>{isKnownAbility(extra) ? tAbility(extra, locale) : `${extra} (?)`}</option>}
      {ATTRIBUTE_NAMES.map((a) => (
        <option key={a} value={a}>{tAttr(a, locale)}</option>
      ))}
    </select>
  );
}

/** The sort a misc item is worn as (necklace, ring ...), with how many can be worn. Sorts come from the system data. */
export function WearSlotSelect({ value, disabled, onChange, className = "" }: SelectProps) {
  const { t, locale } = useT();
  const slots = getWearSlots();
  if (slots.length === 0) return null;
  return (
    <select
      value={resolveWearSlot(value)?.name ?? ""}
      onChange={(e) => onChange(e.target.value)}
      disabled={disabled}
      aria-label={t("sessionCard.equipment.wearSlot")}
      className={`${SELECT_CLS} ${className}`}
    >
      {slots.map((s) => (
        <option key={s.name} value={s.name}>
          {t("sessionCard.equipment.wearSlot")}: {wearSlotLabel(s, locale)} ({s.limit})
        </option>
      ))}
    </select>
  );
}
