"use client";

import type { SessionEquipment } from "@/lib/schemas/session";
import { useT, tBodyPart } from "@/lib/i18n";
import { BODY_PARTS, isBodyPart } from "@/lib/domain/armor";
import { cardArmorPick, cardHpPatch, cardShieldPick } from "@/lib/session/equipment-pick";
import { BaseArmorSelect, ShieldSelect, DisadvantageEditor } from "@/components/ui/equipment-selects";
import { LabeledField, LabeledInput } from "./labeled-field";

interface EquipmentArmorFieldsProps {
  equipment: SessionEquipment;
  disabled: boolean;
  onUpdate: (patch: Partial<SessionEquipment>) => void;
}

/**
 * The equipment card's fields for armor or a shield: base piece, body part
 * (armor only, a shield is not worn on one), HP, AC and disadvantage.
 */
export function EquipmentArmorFields({ equipment, disabled, onUpdate }: EquipmentArmorFieldsProps) {
  const { t, locale } = useT();
  const isArmor = equipment.type === "armor";
  return (
    <>
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        <LabeledField label={t(isArmor ? "sessionCard.equipment.baseArmor" : "sessionCard.equipment.baseShield")}>
          {isArmor ? (
            <BaseArmorSelect
              value={equipment.baseArmor}
              disabled={disabled}
              onChange={(v) => onUpdate({ baseArmor: v })}
              onPick={(a) => onUpdate(cardArmorPick(equipment, a))}
              className="w-full"
            />
          ) : (
            <ShieldSelect
              value={equipment.baseArmor}
              disabled={disabled}
              onChange={(v) => onUpdate({ baseArmor: v })}
              onPick={(s) => onUpdate(cardShieldPick(equipment, s))}
              className="w-full"
            />
          )}
        </LabeledField>
        {/* The same body parts as the give form (not free text), so equipping
            it lands on a real slot. */}
        {isArmor && (
          <LabeledField label={t("equipment.bodypart")}>
            <select
              value={equipment.bodypart}
              onChange={(e) => onUpdate({ bodypart: e.target.value })}
              disabled={disabled}
              className="w-full rounded border border-border bg-bg-base px-1.5 py-0.5 text-[10px] text-text-base disabled:opacity-50 focus:outline-none"
            >
              {!isBodyPart(equipment.bodypart) && <option value={equipment.bodypart}>{equipment.bodypart || "-"}</option>}
              {BODY_PARTS.map((bp) => (
                <option key={bp} value={bp}>{tBodyPart(bp, locale)}</option>
              ))}
            </select>
          </LabeledField>
        )}
        <LabeledInput label="HP" value={String(equipment.hp)} onChange={(v) => onUpdate(cardHpPatch(v))} disabled={disabled} />
        <LabeledInput label="AC" value={String(equipment.ac)} onChange={(v) => onUpdate({ ac: Number(v) || 0 })} disabled={disabled} />
      </div>
      <DisadvantageEditor value={equipment.disadvantage} disabled={disabled} onChange={(v) => onUpdate({ disadvantage: v })} />
    </>
  );
}
