"use client";

import type { DmEquipment } from "@/lib/schemas/character";
import {
  EQUIPMENT_TYPES,
  EQUIPMENT_TYPE_LABEL_KEYS,
  RARITIES,
  RARITY_LABEL_KEYS,
  type EquipmentType,
  type Rarity,
} from "@/lib/domain/equipment-labels";
import { useT } from "@/lib/i18n";
import { useDmEquipmentDraft } from "@/hooks/useDmEquipmentDraft";
import { AutoTextarea } from "@/components/ui/auto-textarea";
import { BonusEditor } from "@/components/ui/bonus-editor";
import { AdvantageEditor, DisadvantageEditor, WearSlotSelect } from "@/components/ui/equipment-selects";
import { DmEquipmentWeaponFields } from "./dm-equipment-weapon-fields";
import { DmEquipmentArmorFields } from "./dm-equipment-armor-fields";
import { inputCls } from "./dm-equipment-styles";

interface DmGiveEquipmentFormProps {
  onGive: (equipment: DmEquipment) => void;
  isPending: boolean;
  /** Edit an existing piece: the form starts from it. */
  initial?: DmEquipment;
  /** Show the form at once (no "+ give equipment" button first). */
  startOpen?: boolean;
  /** Label of the submit button (default: give equipment). */
  submitLabel?: string;
  /** Called on cancel when the form was opened with startOpen. */
  onCancel?: () => void;
}

// One form for all DM equipment: giving from the DM panel, creating in and
// editing the campaign stash.
export function DmGiveEquipmentForm({ onGive, isPending, initial, startOpen = false, submitLabel, onCancel }: DmGiveEquipmentFormProps) {
  const { t } = useT();
  const { open, setOpen, draft, set, submit, cancel } = useDmEquipmentDraft({ initial, startOpen, onGive, onCancel });
  const { type } = draft;

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="rounded bg-accent-gold/20 px-2 py-1 text-xs text-accent-gold hover:bg-accent-gold/30"
      >
        + {t("campaign.giveEquipment")}
      </button>
    );
  }

  return (
    <div className="rounded border border-accent-gold/30 bg-bg-base/50 p-2 space-y-2">
      <div className="flex flex-wrap gap-2">
        <input
          type="text"
          value={draft.name}
          onChange={(e) => set({ name: e.target.value })}
          placeholder={t("sessionCard.equipment.namePlaceholder")} aria-label={t("sessionCard.equipment.namePlaceholder")}
          className={`${inputCls} flex-1 min-w-[120px]`}
        />
        <select value={type} onChange={(e) => set({ type: e.target.value as EquipmentType })} aria-label={t("sessionCard.equipment.type")} className={inputCls}>
          {EQUIPMENT_TYPES.map((ty) => (
            <option key={ty} value={ty}>{t(EQUIPMENT_TYPE_LABEL_KEYS[ty])}</option>
          ))}
        </select>
        <select value={draft.rarity} onChange={(e) => set({ rarity: e.target.value as Rarity })} aria-label={t("sessionCard.equipment.rarity")} className={inputCls}>
          {RARITIES.map((r) => (
            <option key={r} value={r}>{t(RARITY_LABEL_KEYS[r])}</option>
          ))}
        </select>
        {type === "misc" && <WearSlotSelect value={draft.wearSlot} onChange={(v) => set({ wearSlot: v })} className={inputCls} />}
      </div>

      {/* Basföremål ur domändatat - förifyller stats (redigerbara efteråt) */}
      {type === "weapon" && <DmEquipmentWeaponFields draft={draft} set={set} />}
      <DmEquipmentArmorFields draft={draft} set={set} />

      {/* Fördel (vapen/övrigt) ur rullista; nackdel (rustning/sköld) i det
          strukturerade formatet som AC-panelen parsar */}
      {(type === "weapon" || type === "misc") && (
        <AdvantageEditor value={draft.advantage} onChange={(v) => set({ advantage: v })} />
      )}
      {(type === "armor" || type === "shield") && (
        <DisadvantageEditor value={draft.disadvantage} onChange={(v) => set({ disadvantage: v })} />
      )}

      <AutoTextarea
        rows={1}
        value={draft.specialEffect}
        onChange={(e) => set({ specialEffect: e.target.value })}
        placeholder={t("sessionCard.equipment.specialEffect")} aria-label={t("sessionCard.equipment.specialEffect")}
        className={`${inputCls} w-full`}
      />
      {/* Stat-bonusar: rullista (attribut + färdigheter) + ±-stegare */}
      <BonusEditor
        bonuses={draft.bonuses}
        onChange={(bonuses) => set({ bonuses })}
        addButtonClass="text-accent-gold hover:text-accent-gold/80"
      />
      <AutoTextarea
        rows={2}
        value={draft.description}
        onChange={(e) => set({ description: e.target.value })}
        placeholder={t("common.description")} aria-label={t("common.description")}
        className={`${inputCls} w-full`}
      />
      <div className="flex gap-2">
        <button
          onClick={submit}
          disabled={isPending || !draft.name.trim()}
          className="rounded bg-accent-gold/20 px-3 py-1 text-xs text-accent-gold hover:bg-accent-gold/30 disabled:opacity-50"
        >
          {submitLabel ?? t("campaign.giveEquipment")}
        </button>
        <button
          onClick={cancel}
          className="rounded bg-bg-base px-3 py-1 text-xs text-text-faint hover:text-text-muted"
        >
          {t("common.cancel")}
        </button>
      </div>
    </div>
  );
}
