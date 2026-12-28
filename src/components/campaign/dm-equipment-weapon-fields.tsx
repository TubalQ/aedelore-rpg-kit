"use client";

import { useId } from "react";
import { useT } from "@/lib/i18n";
import { weaponPick, type DmEquipmentDraft } from "@/lib/campaign/equipment-draft";
import type { DraftUpdate } from "@/hooks/useDmEquipmentDraft";
import { DiceSelect, AtkSelect, AbilitySelect, BaseWeaponSelect } from "@/components/ui/equipment-selects";
import { inputCls, labelCls } from "./dm-equipment-styles";

/** The DM equipment form's weapon fields: base weapon, damage, ATK, ability, range and break. */
export function DmEquipmentWeaponFields({ draft, set }: { draft: DmEquipmentDraft; set: (update: DraftUpdate) => void }) {
  const { t } = useT();
  const id = useId();
  return (
    <div className="flex flex-wrap gap-2">
      <div>
        <label htmlFor={`${id}-base`} className={labelCls}>{t("sessionCard.equipment.baseWeapon")}</label>
        <BaseWeaponSelect
          id={`${id}-base`}
          value={draft.baseWeapon}
          onChange={(v) => set({ baseWeapon: v })}
          onPick={(w) => set((d) => weaponPick(d, w))}
        />
      </div>
      <div>
        <label htmlFor={`${id}-damage`} className={labelCls}>{t("sessionCard.equipment.damage")}</label>
        <DiceSelect id={`${id}-damage`} value={draft.damage} onChange={(v) => set({ damage: v })} className="w-24" />
      </div>
      <div>
        <label htmlFor={`${id}-atk`} className={labelCls}>{t("sessionCard.equipment.atk")}</label>
        <AtkSelect id={`${id}-atk`} value={draft.atkBonus} onChange={(v) => set({ atkBonus: v })} className="w-20" />
      </div>
      <div>
        <label htmlFor={`${id}-ability`} className={labelCls}>{t("sessionCard.equipment.ability")}</label>
        <AbilitySelect id={`${id}-ability`} value={draft.ability} onChange={(v) => set({ ability: v })} className="w-32" />
      </div>
      <div>
        <label htmlFor={`${id}-range`} className={labelCls}>{t("sessionCard.equipment.range")}</label>
        <input id={`${id}-range`} type="text" value={draft.range} onChange={(e) => set({ range: e.target.value })} placeholder="1 / 20:40" className={`${inputCls} w-20`} />
      </div>
      <div>
        <label htmlFor={`${id}-break`} className={labelCls}>{t("sessionCard.equipment.break")}</label>
        <input id={`${id}-break`} type="text" value={draft.breakVal} onChange={(e) => set({ breakVal: e.target.value })} className={`${inputCls} w-16`} />
      </div>
    </div>
  );
}
