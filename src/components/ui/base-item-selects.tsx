"use client";

import { WEAPON_CATEGORIES, getWeaponsByType, getWeapon } from "@/lib/domain/weapons";
import type { WeaponData } from "@/lib/domain/weapons";
import { ARMOR, SHIELDS, BODY_PARTS } from "@/lib/domain/armor";
import type { ArmorData, ShieldData } from "@/lib/domain/armor";
import { useT, tBodyPart, tWeaponType } from "@/lib/i18n";
import { LegacyOption, SELECT_CLS, type SelectProps } from "./equipment-select-parts";

/** Basvapen ur vapendatat; anropar onPick med hela vapnet för förifyllnad. */
export function BaseWeaponSelect({ id, value, disabled, onChange, onPick, className = "" }: SelectProps & { onPick: (weapon: WeaponData) => void }) {
  const { t, locale } = useT();
  const names = WEAPON_CATEGORIES.flatMap((c) => getWeaponsByType(c).map((w) => w.name));
  return (
    <select
      id={id}
      value={value}
      onChange={(e) => {
        onChange(e.target.value);
        const w = getWeapon(e.target.value);
        if (w) onPick(w);
      }}
      disabled={disabled}
      className={`${SELECT_CLS} ${className}`}
    >
      <option value="">{t("equipSelect.custom")}</option>
      <LegacyOption value={value} known={names} />
      {WEAPON_CATEGORIES.map((cat) => (
        <optgroup key={cat} label={tWeaponType(cat, locale)}>
          {getWeaponsByType(cat).map((w) => (
            <option key={w.name} value={w.name}>{w.name}</option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

/** Basrustning (alla kroppsdelar); onPick förifyller AC/HP/kroppsdel/nackdel. */
export function BaseArmorSelect({ id, value, disabled, onChange, onPick, className = "" }: SelectProps & { onPick: (armor: ArmorData) => void }) {
  const { t, locale } = useT();
  const names = ARMOR.map((a) => a.name);
  return (
    <select
      id={id}
      value={value}
      onChange={(e) => {
        onChange(e.target.value);
        const a = ARMOR.find((x) => x.name === e.target.value);
        if (a) onPick(a);
      }}
      disabled={disabled}
      className={`${SELECT_CLS} ${className}`}
    >
      <option value="">{t("equipSelect.custom")}</option>
      <LegacyOption value={value} known={names} />
      {BODY_PARTS.map((part) => (
        <optgroup key={part} label={tBodyPart(part, locale)}>
          {ARMOR.filter((a) => a.bodypart === part).map((a) => (
            <option key={a.name} value={a.name}>{a.name}</option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

/** Bassköld; onPick förifyller AC/HP/skada/nackdel. */
export function ShieldSelect({ id, value, disabled, onChange, onPick, className = "" }: SelectProps & { onPick: (shield: ShieldData) => void }) {
  const { t } = useT();
  const names = SHIELDS.map((s) => s.name);
  return (
    <select
      id={id}
      value={value}
      onChange={(e) => {
        onChange(e.target.value);
        const s = SHIELDS.find((x) => x.name === e.target.value);
        if (s) onPick(s);
      }}
      disabled={disabled}
      className={`${SELECT_CLS} ${className}`}
    >
      <option value="">{t("equipSelect.custom")}</option>
      <LegacyOption value={value} known={names} />
      {SHIELDS.map((s) => (
        <option key={s.name} value={s.name}>{s.name}</option>
      ))}
    </select>
  );
}
