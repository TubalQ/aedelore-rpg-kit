"use client";

import type { SessionEquipment } from "@/lib/schemas/session";
import { useT } from "@/lib/i18n";
import { cardWeaponPick } from "@/lib/session/equipment-pick";
import { DiceSelect, AtkSelect, AbilitySelect, BaseWeaponSelect } from "@/components/ui/equipment-selects";
import { LabeledField, LabeledInput } from "./labeled-field";

interface EquipmentWeaponFieldsProps {
  equipment: SessionEquipment;
  disabled: boolean;
  onUpdate: (patch: Partial<SessionEquipment>) => void;
}

/** The equipment card's weapon fields: base weapon, ATK, ability, damage, range and break. */
export function EquipmentWeaponFields({ equipment, disabled, onUpdate }: EquipmentWeaponFieldsProps) {
  const { t } = useT();
  return (
    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
      <LabeledField label={t("sessionCard.equipment.baseWeapon")}>
        <BaseWeaponSelect
          value={equipment.baseWeapon}
          disabled={disabled}
          onChange={(v) => onUpdate({ baseWeapon: v })}
          onPick={(w) => onUpdate(cardWeaponPick(equipment, w))}
          className="w-full"
        />
      </LabeledField>
      <LabeledField label={t("sessionCard.equipment.atk")}>
        <AtkSelect value={equipment.atkBonus} disabled={disabled} onChange={(v) => onUpdate({ atkBonus: v })} className="w-full" />
      </LabeledField>
      {equipment.type === "weapon" && (
        <LabeledField label={t("sessionCard.equipment.ability")}>
          <AbilitySelect value={equipment.ability} disabled={disabled} onChange={(v) => onUpdate({ ability: v })} className="w-full" />
        </LabeledField>
      )}
      <LabeledField label={t("sessionCard.equipment.damage")}>
        <DiceSelect value={equipment.damage} disabled={disabled} onChange={(v) => onUpdate({ damage: v })} className="w-full" />
      </LabeledField>
      <LabeledInput label={t("sessionCard.equipment.range")} value={equipment.range} onChange={(v) => onUpdate({ range: v })} disabled={disabled} />
      <LabeledInput label={t("sessionCard.equipment.break")} value={equipment.breakVal} onChange={(v) => onUpdate({ breakVal: v })} disabled={disabled} />
    </div>
  );
}
