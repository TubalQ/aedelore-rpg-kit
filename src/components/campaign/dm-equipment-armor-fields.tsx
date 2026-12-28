"use client";

import { useId } from "react";
import { BODY_PARTS } from "@/lib/domain/armor";
import { useT, tBodyPart } from "@/lib/i18n";
import { armorPick, shieldPick, type DmEquipmentDraft } from "@/lib/campaign/equipment-draft";
import type { DraftUpdate } from "@/hooks/useDmEquipmentDraft";
import { DiceSelect, BaseArmorSelect, ShieldSelect } from "@/components/ui/equipment-selects";
import { inputCls, labelCls } from "./dm-equipment-styles";

interface FieldsProps {
  draft: DmEquipmentDraft;
  set: (update: DraftUpdate) => void;
}

/** The DM equipment form's fields for armor or a shield: the base piece, then AC and HP. */
export function DmEquipmentArmorFields({ draft, set }: FieldsProps) {
  const { t, locale } = useT();
  const { type } = draft;
  const id = useId();
  return (
    <>
      {type === "armor" && (
        <div className="flex flex-wrap gap-2">
          <div>
            <label htmlFor={`${id}-base`} className={labelCls}>{t("sessionCard.equipment.baseArmor")}</label>
            <BaseArmorSelect
              id={`${id}-base`}
              value={draft.baseArmor}
              onChange={(v) => set({ baseArmor: v })}
              onPick={(a) => set((d) => armorPick(d, a))}
            />
          </div>
          <select value={draft.bodypart} onChange={(e) => set({ bodypart: e.target.value })} aria-label={t("equipment.bodypart")} className={`${inputCls} self-end`}>
            {BODY_PARTS.map((bp) => (
              <option key={bp} value={bp}>{tBodyPart(bp, locale)}</option>
            ))}
          </select>
        </div>
      )}

      {type === "shield" && (
        <div className="flex flex-wrap gap-2">
          <div>
            <label htmlFor={`${id}-base`} className={labelCls}>{t("sessionCard.equipment.baseShield")}</label>
            <ShieldSelect
              id={`${id}-base`}
              value={draft.baseArmor}
              onChange={(v) => set({ baseArmor: v })}
              onPick={(s) => set((d) => shieldPick(d, s))}
            />
          </div>
          <div>
            <label htmlFor={`${id}-damage`} className={labelCls}>{t("sessionCard.equipment.damage")}</label>
            <DiceSelect id={`${id}-damage`} value={draft.damage} onChange={(v) => set({ damage: v })} className="w-24" />
          </div>
        </div>
      )}

      {(type === "armor" || type === "shield") && (
        <div className="flex flex-wrap gap-2">
          <div>
            <label htmlFor={`${id}-ac`} className={labelCls}>AC</label>
            <input id={`${id}-ac`} type="number" value={draft.ac} onChange={(e) => set({ ac: e.target.value })} className={`${inputCls} w-16`} />
          </div>
          <div>
            <label htmlFor={`${id}-hp`} className={labelCls}>HP</label>
            <input id={`${id}-hp`} type="number" value={draft.hp} onChange={(e) => set({ hp: e.target.value })} className={`${inputCls} w-16`} />
          </div>
        </div>
      )}
    </>
  );
}
