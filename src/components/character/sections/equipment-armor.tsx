"use client";

import { useId } from "react";
import type { CharacterData } from "@/lib/schemas/character";
import { BODY_PARTS, getArmorBySlot, computeTotalAc } from "@/lib/domain/armor";
import { armorHpPatch, equipArmorPatch, takeOffArmorPatch } from "@/lib/character/equipment";
import { useT, tArmorWeight, tBodyPart } from "@/lib/i18n";
import { CompactSelect } from "@/components/ui/compact-select";
import { EffectChips } from "./effect-chips";
import { HpStepper } from "./hp-stepper";

interface EquipmentArmorProps {
  data: CharacterData;
  /** Each slot picks any base piece; else it shows what is worn, and taking it off puts a base piece in the pack. */
  freePick: boolean;
  onChange: (partial: Partial<CharacterData>) => void;
}

/** One row per body part: the armor worn there, its effects and its HP. */
export function EquipmentArmor({ data, freePick, onChange }: EquipmentArmorProps) {
  const { t, locale } = useT();
  const fieldId = useId();
  const totalAc = computeTotalAc(data.equippedArmor);

  function updateArmorHp(index: number, hp: number) {
    onChange(armorHpPatch(data, index, hp));
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium text-text-muted">{t("equipment.armor")}</h3>
        <span className="text-sm font-mono font-bold text-accent-gold">
          {t("equipment.totalAc")}: {totalAc}
        </span>
      </div>

      <div className="grid gap-2 min-w-0">
        {BODY_PARTS.map((slot) => {
          const equipped = data.equippedArmor.find((a) => a.bodypart === slot);
          const armorIndex = data.equippedArmor.findIndex((a) => a.bodypart === slot);
          const options = getArmorBySlot(slot);
          // Ett utrustat DM/special-föremål finns inte i bas-rustningslistan → lägg det
          // som en egen option, annars visar <select> "none" fast det är utrustat.
          const equippedIsCustom = !!equipped && !options.some((a) => a.name === equipped.name);
          const broken = equipped && equipped.hp <= 0;
          const selectId = `${fieldId}-${slot}`;
          const slotClass = "w-16 shrink-0 text-[11px] uppercase tracking-wide text-text-faint";

          return (
            <div key={slot} className={`min-w-0 rounded-lg border px-3 py-2.5 ${
              broken ? "border-accent-red/35 bg-accent-red/5" : "border-border/50 bg-bg-base"
            }`}>
              <div className="flex items-center gap-2 min-w-0">
                {/* With a select the body part is its label. */}
                {freePick ? (
                  <label htmlFor={selectId} className={slotClass}>{tBodyPart(slot, locale)}</label>
                ) : (
                  <span className={slotClass}>{tBodyPart(slot, locale)}</span>
                )}
                {/* Wrapper styr bredden; den stängda rutan visar bara namnet
                    (CompactSelect), så en lång option klipps inte på mobil. */}
                <div className="flex-1 min-w-0">
                  {!freePick ? (
                    <div className="flex items-center gap-2">
                      <span className={`min-w-0 flex-1 truncate text-sm ${equipped ? "text-text-base" : "text-text-faint"}`}>{equipped?.name ?? t("equipment.noneOption")}</span>
                      {equipped && (
                        <button
                          type="button"
                          onClick={() => onChange(takeOffArmorPatch(data, slot))}
                          className="shrink-0 rounded-md border border-border/60 px-2.5 py-1.5 text-xs text-text-muted hover:border-accent-red/60 hover:text-accent-red"
                        >
                          {t("equipment.unequip")}
                        </button>
                      )}
                    </div>
                  ) : (
                  <CompactSelect
                    id={selectId}
                    shown={equipped?.name ?? t("equipment.noneOption")}
                    shownClassName={equipped ? "text-text-base" : "text-text-faint"}
                    value={equipped?.name ?? ""}
                    onChange={(e) => {
                      const patch = equipArmorPatch(data, slot, e.target.value);
                      if (patch) onChange(patch);
                    }}
                  >
                    <option value="">{t("equipment.noneOption")}</option>
                    {equippedIsCustom && equipped && (
                      <option value={equipped.name}>
                        {equipped.name} ({t("stat.ac")} +{equipped.ac}, {t("stat.hp")} {equipped.maxHp})
                      </option>
                    )}
                    {options.map((a) => (
                      <option key={a.name} value={a.name}>
                        {a.name} ({t("stat.ac")} +{a.ac}, {t("stat.hp")} {a.hp}, {tArmorWeight(a.type, locale)})
                      </option>
                    ))}
                  </CompactSelect>
                  )}
                </div>
              </div>
              {equipped && (
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
                  <span className="font-mono text-xs text-text-muted">{t("stat.ac")} +{equipped.ac}</span>
                  <EffectChips item={equipped} />
                  <div className="ml-auto">
                    <HpStepper
                      hp={equipped.hp}
                      maxHp={equipped.maxHp}
                      broken={broken}
                      label={equipped.name}
                      onDec={() => updateArmorHp(armorIndex, equipped.hp - 1)}
                      onInc={() => updateArmorHp(armorIndex, equipped.hp + 1)}
                    />
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
