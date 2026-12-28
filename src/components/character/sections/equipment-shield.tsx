"use client";

import type { CharacterData } from "@/lib/schemas/character";
import { SHIELDS } from "@/lib/domain/armor";
import { pickShieldPatch, shieldHpPatch, takeOffShieldPatch } from "@/lib/character/equipment";
import { useT } from "@/lib/i18n";
import { CompactSelect } from "@/components/ui/compact-select";
import { EffectChips } from "./effect-chips";
import { HpStepper } from "./hp-stepper";

interface EquipmentShieldProps {
  data: CharacterData;
  /** The picker picks any base shield; else it shows the shield, and taking it off puts a base one in the pack. */
  freePick: boolean;
  onChange: (partial: Partial<CharacterData>) => void;
}

/** The shield picker, with the shield's block, effects and HP. */
export function EquipmentShield({ data, freePick, onChange }: EquipmentShieldProps) {
  const { t } = useT();

  function equipShield(shieldName: string) {
    const patch = pickShieldPatch(data, shieldName);
    if (patch) onChange(patch);
  }

  function updateShieldHp(hp: number) {
    const patch = shieldHpPatch(data, hp);
    if (patch) onChange(patch);
  }

  return (
    <div className="space-y-2">
      <h3 className="text-sm font-medium text-text-muted">{t("equipment.shield")}</h3>
      <div className={`min-w-0 rounded-lg border px-3 py-2.5 ${
        data.equippedShield && data.equippedShield.hp <= 0 ? "border-accent-red/35 bg-accent-red/5" : "border-border/50 bg-bg-base"
      }`}>
        {!freePick ? (
          <div className="flex items-center gap-2">
            <span className={`min-w-0 flex-1 truncate text-sm ${data.equippedShield ? "text-text-base" : "text-text-faint"}`}>{data.equippedShield?.name ?? t("equipment.noneOption")}</span>
            {data.equippedShield && (
              <button
                type="button"
                onClick={() => onChange(takeOffShieldPatch(data))}
                className="shrink-0 rounded-md border border-border/60 px-2.5 py-1.5 text-xs text-text-muted hover:border-accent-red/60 hover:text-accent-red"
              >
                {t("equipment.unequip")}
              </button>
            )}
          </div>
        ) : (
        <CompactSelect
          aria-label={t("equipment.shield")}
          shown={data.equippedShield?.name ?? t("equipment.noneOption")}
          shownClassName={data.equippedShield ? "text-text-base" : "text-text-faint"}
          value={data.equippedShield?.name ?? ""}
          onChange={(e) => equipShield(e.target.value)}
        >
          <option value="">{t("equipment.noneOption")}</option>
          {data.equippedShield && !SHIELDS.some((s) => s.name === data.equippedShield!.name) && (
            <option value={data.equippedShield.name}>
              {data.equippedShield.name} ({t("stat.blockAc")} {data.equippedShield.ac}, {t("stat.hp")} {data.equippedShield.maxHp})
            </option>
          )}
          {SHIELDS.map((s) => (
            <option key={s.name} value={s.name}>
              {s.name} ({t("stat.blockAc")} {s.ac}, {t("stat.hp")} {s.hp}, {t("stat.dmg")} {s.damage})
            </option>
          ))}
        </CompactSelect>
        )}
        {data.equippedShield && (
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="font-mono text-xs text-text-muted">{t("stat.blockAc")} {data.equippedShield.ac}</span>
            <EffectChips item={data.equippedShield} />
            <div className="ml-auto">
              <HpStepper
                hp={data.equippedShield.hp}
                maxHp={data.equippedShield.maxHp}
                broken={data.equippedShield.hp <= 0}
                label={data.equippedShield.name}
                onDec={() => updateShieldHp(data.equippedShield!.hp - 1)}
                onInc={() => updateShieldHp(data.equippedShield!.hp + 1)}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
