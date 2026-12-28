"use client";

import type { CharacterData } from "@/lib/schemas/character";
import { resolveWearSlot } from "@/lib/domain/wear-slots";
import { isBodyPart } from "@/lib/domain/armor";
import { weaponSlots } from "@/lib/character/equipment";
import {
  equipDmArmorPatch,
  equipDmShieldPatch,
  equipDmWeaponPatch,
  isDmItemEquipped,
  takeOffDmItemPatch,
  wearDmItemPatch,
  type DmWornView,
} from "@/lib/character/dm-equipment";
import { useT, tBodyPart } from "@/lib/i18n";
import type { SheetGive } from "@/hooks/usePlayerGive";
import { GiveToCharacter } from "../give-to-character";
import { MiscWear } from "./dm-misc-wear";

interface DmEquipmentActionsProps {
  data: CharacterData;
  index: number;
  worn: DmWornView;
  onChange: (partial: Partial<CharacterData>) => void;
  /** Giving it to another character of the campaign: it comes off first if equipped or worn. */
  give?: SheetGive;
}

/** What the player can do with one DM item: wear it, equip it, or see that it is equipped, and give it away. */
export function DmEquipmentActions({ data, index: i, worn, onChange, give }: DmEquipmentActionsProps) {
  const { t, locale } = useT();
  const eq = data.dmEquipment[i];

  function apply(patch: Partial<CharacterData> | null) {
    if (patch) onChange(patch);
  }

  return (
    <div className="flex flex-wrap items-center gap-2 pt-1">
      {eq.type === "misc" ? (
        <MiscWear
          worn={worn.wornIndex(i) >= 0}
          counts={worn.counting.has(i)}
          slot={resolveWearSlot(eq.wearSlot)}
          wornInSlot={worn.wornInSlot(resolveWearSlot(eq.wearSlot)?.name ?? "")}
          locale={locale}
          onWear={() => apply(wearDmItemPatch(data, i))}
          onTakeOff={() => apply(takeOffDmItemPatch(data, i))}
        />
      ) : isDmItemEquipped(data, eq) ? (
        <span className="rounded bg-bg-surface px-2 py-0.5 text-accent-green/70">
          {t("dmEquipment.equipped")}
        </span>
      ) : (
        <>
          {eq.type === "weapon" && (
            <button
              onClick={() => apply(equipDmWeaponPatch(data, i))}
              disabled={data.equippedWeapons.length >= weaponSlots()}
              className="rounded bg-accent-green/10 px-2 py-0.5 text-accent-green hover:bg-accent-green/20 disabled:opacity-30"
            >
              {t("dmEquipment.equip")}
            </button>
          )}
          {eq.type === "armor" && eq.bodypart && (
            <button
              onClick={() => apply(equipDmArmorPatch(data, i))}
              className="rounded bg-accent-green/10 px-2 py-0.5 text-accent-green hover:bg-accent-green/20"
            >
              {t("dmEquipment.equip")} ({isBodyPart(eq.bodypart) ? tBodyPart(eq.bodypart, locale) : eq.bodypart})
            </button>
          )}
          {eq.type === "shield" && (
            <button
              onClick={() => apply(equipDmShieldPatch(data, i))}
              className="rounded bg-accent-green/10 px-2 py-0.5 text-accent-green hover:bg-accent-green/20"
            >
              {t("dmEquipment.equip")}
            </button>
          )}
        </>
      )}
      {give && <GiveToCharacter what={eq.name} give={give} item={() => ({ kind: "equipment", name: eq.name, stashId: eq.stashId })} />}
    </div>
  );
}
