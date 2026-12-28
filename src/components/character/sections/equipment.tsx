"use client";

import type { CharacterData } from "@/lib/schemas/character";
import { aggregateDisadvantages } from "@/lib/domain/armor";
import { useT } from "@/lib/i18n";
import { EquipmentWeapons } from "./equipment-weapons";
import { EquipmentArmor } from "./equipment-armor";
import { EquipmentShield } from "./equipment-shield";

interface EquipmentProps {
  data: CharacterData;
  /**
   * The pickers pick any base weapon, armor and shield (outside a campaign,
   * while the character is made, and for the DM). Without it the character
   * wears what it owns: it equips from the pack, and taking a base
   * piece off puts it back there. Default true.
   */
  freePick?: boolean;
  onChange: (partial: Partial<CharacterData>) => void;
}

export function EquipmentSection({ data, freePick = true, onChange }: EquipmentProps) {
  const { t } = useT();
  const penalties = aggregateDisadvantages(data.equippedArmor, data.equippedShield);

  return (
    <section className="min-w-0 rounded-lg border border-border bg-bg-surface p-4 space-y-4">
      <h2 className="text-lg font-semibold text-text-base">{t("equipment.title")}</h2>
      {!freePick && <p className="text-xs text-text-muted">{t("equipment.ownedHint")}</p>}

      {/* --- Weapons --- */}
      <EquipmentWeapons data={data} freePick={freePick} onChange={onChange} />

      {/* --- Armor --- */}
      <EquipmentArmor data={data} freePick={freePick} onChange={onChange} />

      {/* --- Shield --- */}
      <EquipmentShield data={data} freePick={freePick} onChange={onChange} />

      {/* --- Armor Penalties --- */}
      {Object.keys(penalties).length > 0 && (
        <div className="rounded border border-accent-red/20 bg-accent-red/5 px-3 py-2">
          <span className="text-xs text-accent-red font-medium">{t("equipment.armorPenalty")} </span>
          <span className="text-xs text-accent-red/80">
            {Object.entries(penalties)
              .map(([skill, val]) => `${val} ${skill}`)
              .join(", ")}
          </span>
        </div>
      )}
    </section>
  );
}
