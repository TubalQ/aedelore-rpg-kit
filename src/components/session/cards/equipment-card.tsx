"use client";

import { useState } from "react";
import type { SessionEquipment } from "@/lib/schemas/session";
import { ContentMeta } from "./content-meta";
import { VisibilityPicker } from "./visibility-picker";
import { HeldBy } from "./held-by";
import { X } from "lucide-react";
import { useT } from "@/lib/i18n";
import { GiveToButton, type GiveHandlers } from "../play/give-to";
import { AutoTextarea } from "@/components/ui/auto-textarea";
import { BonusEditor } from "@/components/ui/bonus-editor";
import { AdvantageEditor, WearSlotSelect } from "@/components/ui/equipment-selects";
import { EquipmentWeaponFields } from "./equipment-weapon-fields";
import { EquipmentArmorFields } from "./equipment-armor-fields";
import {
  EQUIPMENT_TYPES,
  EQUIPMENT_TYPE_LABEL_KEYS,
  RARITIES,
  RARITY_LABEL_KEYS,
  type Rarity,
} from "@/lib/domain/equipment-labels";

const RARITY_STYLES: Record<string, string> = {
  common: "border-border/50 text-text-base",
  enchanted: "border-accent-blue/35 text-accent-blue",
  rare: "border-accent-purple/35 text-accent-purple",
  legendary: "border-accent-gold/50 text-accent-gold",
};

interface EquipmentCardProps {
  equipment: SessionEquipment;
  mode: "prep" | "play";
  disabled: boolean;
  onUpdate: (patch: Partial<SessionEquipment>, immediate?: boolean) => void;
  onRemove: () => void;
  placeNames: string[];
  onAssignToPlace: (place: string) => void;
  onChangeDay: (day: number | null) => void;
  onChangeTime: (time: string | null) => void;
  /** Play mode: handing it to characters and taking it back. */
  give?: GiveHandlers;
}

export function EquipmentCard({
  equipment, mode, disabled, onUpdate, onRemove,
  placeNames, onAssignToPlace, onChangeDay, onChangeTime,
  give,
}: EquipmentCardProps) {
  const { t } = useT();
  const [expanded, setExpanded] = useState(mode === "prep");
  const rarityStyle = RARITY_STYLES[equipment.rarity] ?? RARITY_STYLES.common;

  return (
    <div className={`@container rounded border ${rarityStyle} bg-accent-green/5 p-2 space-y-1`}>
      <div className="flex flex-wrap items-center gap-2 @md:flex-nowrap">
        <button onClick={() => setExpanded(!expanded)} aria-expanded={expanded} className="p-2 -m-2 text-xs text-accent-green shrink-0">
          {expanded ? "▼" : "▶"}
        </button>
        <span className="text-xs text-accent-green shrink-0">{t("sessionCard.badge.equipment")}</span>
        <input
          type="text"
          value={equipment.name}
          onChange={(e) => onUpdate({ name: e.target.value })}
          disabled={disabled}
          className="min-w-24 flex-1 bg-transparent text-sm font-medium text-text-base border-b border-transparent focus:border-accent-green focus:outline-none disabled:opacity-50"
          placeholder={t("sessionCard.equipment.namePlaceholder")} aria-label={t("sessionCard.equipment.namePlaceholder")}
        />
        <select
          value={equipment.type}
          onChange={(e) => onUpdate({ type: e.target.value as SessionEquipment["type"] })}
          disabled={disabled}
          aria-label={t("sessionCard.equipment.type")}
          className="rounded border border-border bg-bg-base px-1.5 py-0.5 text-[10px] text-text-muted disabled:opacity-50 shrink-0"
        >
          {EQUIPMENT_TYPES.map((val) => (
            <option key={val} value={val}>{t(EQUIPMENT_TYPE_LABEL_KEYS[val])}</option>
          ))}
        </select>
        {mode === "play" && <HeldBy names={equipment.givenTo} className="text-accent-green" />}
        <VisibilityPicker value={equipment} holders={equipment} disabled={disabled} onChange={(v) => onUpdate(v)} />
        {!disabled && mode === "prep" && (
          <button onClick={onRemove} aria-label={t("sessionCard.removeCard", { name: equipment.name || t("sessionCard.equipment.namePlaceholder") })} className="p-2 -m-2 text-accent-red hover:text-accent-red shrink-0"><X size={14} /></button>
        )}
      </div>
      {expanded && (
        <div className="ml-5 space-y-1.5">
          <AutoTextarea
            value={equipment.description}
            onChange={(e) => onUpdate({ description: e.target.value })}
            disabled={disabled}
            rows={2}
            className="w-full rounded border border-border bg-bg-base px-2 py-1 text-xs text-text-base disabled:opacity-50 focus:outline-none"
            placeholder={t("common.description")} aria-label={t("common.description")}
          />
          {mode === "prep" && (
            <AutoTextarea
              value={equipment.notes}
              onChange={(e) => onUpdate({ notes: e.target.value })}
              disabled={disabled}
              rows={1}
              className="w-full rounded border border-accent-gold/20 bg-bg-base px-2 py-1 text-xs text-accent-gold/80 disabled:opacity-50 focus:border-accent-gold focus:outline-none"
              placeholder={t("sessionCard.notesLabel")} aria-label={t("sessionCard.notesLabel")}
            />
          )}

          <div className="flex flex-wrap gap-1.5">
            <select
              value={equipment.rarity}
              onChange={(e) => onUpdate({ rarity: e.target.value as Rarity })}
              disabled={disabled}
              aria-label={t("sessionCard.equipment.rarity")}
              className="rounded border border-border bg-bg-base px-1.5 py-0.5 text-[10px] text-text-muted disabled:opacity-50"
            >
              {RARITIES.map((r) => (
                <option key={r} value={r}>{t(RARITY_LABEL_KEYS[r])}</option>
              ))}
            </select>
            {equipment.type === "misc" && (
              <WearSlotSelect
                value={equipment.wearSlot}
                disabled={disabled}
                onChange={(v) => onUpdate({ wearSlot: v })}
                className="py-0.5 text-[10px] text-text-muted"
              />
            )}
          </div>

          {/* Weapon fields only for a weapon: a misc piece (ring, trinket) has none,
              as in the give form. */}
          {equipment.type === "weapon" && (
            <EquipmentWeaponFields equipment={equipment} disabled={disabled} onUpdate={onUpdate} />
          )}
          {(equipment.type === "weapon" || equipment.type === "misc") && (
            <AdvantageEditor value={equipment.advantage} disabled={disabled} onChange={(v) => onUpdate({ advantage: v })} />
          )}

          {(equipment.type === "armor" || equipment.type === "shield") && (
            <EquipmentArmorFields equipment={equipment} disabled={disabled} onUpdate={onUpdate} />
          )}

          {/* Specialeffekter är ofta längre beskrivande text - autosize-textarea, inte enradig input */}
          <label className="block">
            <span className="text-[10px] text-text-faint">{t("sessionCard.equipment.specialEffect")}</span>
            <AutoTextarea
              value={equipment.specialEffect}
              onChange={(e) => onUpdate({ specialEffect: e.target.value })}
              disabled={disabled}
              rows={1}
              className="w-full rounded border border-border bg-bg-base px-1.5 py-0.5 text-[10px] text-text-base disabled:opacity-50 focus:outline-none"
            />
          </label>

          {/* Stat-bonusar: rullista (attribut + färdigheter) + ±-stegare */}
          <BonusEditor
            bonuses={equipment.bonuses}
            disabled={disabled}
            onChange={(bonuses) => onUpdate({ bonuses })}
            addButtonClass="text-accent-green hover:text-accent-green"
          />

          {mode === "play" && give && (
            <GiveToButton what={equipment.name} holders={equipment} disabled={disabled || !equipment.name} {...give} />
          )}

          {mode === "prep" && (
            <ContentMeta
              day={equipment.day}
              time={equipment.time}
              disabled={disabled}
              placeNames={placeNames}
              currentPlace={equipment.plannedLocation}
              onChangeDay={onChangeDay}
              onChangeTime={onChangeTime}
              onAssignToPlace={onAssignToPlace}
            />
          )}
        </div>
      )}
    </div>
  );
}
