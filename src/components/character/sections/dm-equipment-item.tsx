"use client";

import type { CharacterData } from "@/lib/schemas/character";
import type { DmWornView } from "@/lib/character/dm-equipment";
import { tAbility, useT } from "@/lib/i18n";
import { gameText } from "@/lib/i18n/game-terms";
import { signed } from "@/lib/domain/creatures";
import { signedBonus } from "@/lib/domain/weapon-text";
import { equipmentTypeLabel, rarityLabel } from "@/lib/domain/equipment-labels";
import type { SheetGive } from "@/hooks/usePlayerGive";
import { DmEquipmentActions } from "./dm-equipment-actions";

const RARITY_STYLES: Record<string, string> = {
  common: "border-border/50 text-text-base",
  enchanted: "border-accent-blue/35 text-accent-blue",
  rare: "border-accent-purple/35 text-accent-purple",
  legendary: "border-accent-gold/50 text-accent-gold",
};

function getRarityStyle(rarity: string | undefined): string {
  return RARITY_STYLES[rarity ?? "common"] ?? RARITY_STYLES.common;
}

interface DmEquipmentItemProps {
  data: CharacterData;
  index: number;
  worn: DmWornView;
  isOpen: boolean;
  onToggle: () => void;
  onChange: (partial: Partial<CharacterData>) => void;
  give?: SheetGive;
}

/** One item from the DM: its name and rarity, and when open its values and what can be done with it. */
export function DmEquipmentItem({ data, index: i, worn, isOpen, onToggle, onChange, give }: DmEquipmentItemProps) {
  const { t, locale } = useT();
  const eq = data.dmEquipment[i];
  const style = getRarityStyle(eq.rarity);
  return (
    <div className={`rounded border ${style.split(" ")[0]} bg-bg-base`}>
      <button
        onClick={onToggle}
        className="w-full flex items-center justify-between px-3 py-2 text-left"
      >
        <div className="flex items-center gap-2">
          <span className={`text-sm font-medium ${style.split(" ").slice(1).join(" ")}`}>
            {eq.name}
          </span>
          <span className="text-[10px] text-text-faint uppercase">{equipmentTypeLabel(eq.type, t)}</span>
          {eq.rarity && eq.rarity !== "common" && (
            <span className={`text-[10px] uppercase ${style.split(" ").slice(1).join(" ")}`}>
              {rarityLabel(eq.rarity, t)}
            </span>
          )}
        </div>
      </button>
      {isOpen && (
        <div className="px-3 pb-3 space-y-2 text-xs">
          {eq.description && (
            <p className="text-text-muted">{eq.description}</p>
          )}
          {eq.specialEffect && (
            <p className="text-accent-purple">{eq.specialEffect}</p>
          )}
          <div className="flex gap-3 text-text-faint flex-wrap">
            {eq.damage?.trim() && <span>{t("stat.dmg")}: {eq.damage}</span>}
            {(eq.atkBonus?.trim() || (eq.type === "weapon" && eq.ability)) && (
              <span>{t("stat.atk")}: {signedBonus(eq.atkBonus ?? "") || "+0"}{eq.type === "weapon" && eq.ability ? ` + ${tAbility(eq.ability, locale)}` : ""}</span>
            )}
            {eq.range?.trim() && <span>{t("dmEquipment.range")}: {eq.range}</span>}
            {eq.ac !== undefined && <span>{t("stat.ac")}: +{eq.ac}</span>}
            {eq.hp !== undefined && eq.maxHp !== undefined && (
              <span className={eq.hp <= 0 ? "text-accent-red" : ""}>
                {t("stat.hp")}: {eq.hp}/{eq.maxHp}
              </span>
            )}
            {eq.hp !== undefined && eq.maxHp === undefined && <span>{t("stat.hp")}: {eq.hp}</span>}
            {eq.advantage && <span className="text-accent-green">{t("stat.adv")}: {eq.advantage}</span>}
            {eq.disadvantage && <span className="text-accent-red">{t("stat.dis")}: {gameText("armor", locale)(eq.disadvantage)}</span>}
          </div>
          {eq.bonuses && eq.bonuses.length > 0 && (
            <div className="flex gap-2">
              {eq.bonuses.map((b, j) => (
                <span key={j} className="text-accent-green">{signed(b.value)} {b.stat}</span>
              ))}
            </div>
          )}
          <DmEquipmentActions data={data} index={i} worn={worn} onChange={onChange} give={give} />
        </div>
      )}
    </div>
  );
}
