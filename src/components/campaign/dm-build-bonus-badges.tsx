"use client";

import { useT } from "@/lib/i18n";
import type { BonusSources } from "@/lib/domain/bonus-calc";

/** Where an attribute's bonus comes from: race, class, religion, Void corruption and each equipped item. */
export function DmBuildBonusBadges({ bonus }: { bonus: Pick<BonusSources, "race" | "class" | "religion" | "void" | "equipmentItems"> }) {
  const { t } = useT();
  return (
    <div className="flex gap-1 flex-wrap">
      {bonus.race !== 0 && (
        <span className="text-[9px] text-accent-green">{t("dmBuild.bonusRace")} {bonus.race > 0 ? "+" : ""}{bonus.race}</span>
      )}
      {bonus.class !== 0 && (
        <span className="text-[9px] text-accent-blue">{t("dmBuild.bonusClass")} {bonus.class > 0 ? "+" : ""}{bonus.class}</span>
      )}
      {bonus.religion !== 0 && (
        <span className="text-[9px] text-accent-purple">{t("dmBuild.bonusReligion")} {bonus.religion > 0 ? "+" : ""}{bonus.religion}</span>
      )}
      {bonus.void !== 0 && (
        <span className="text-[9px] text-accent-purple">{t("void.bonusSource")} {bonus.void > 0 ? "+" : ""}{bonus.void}</span>
      )}
      {/* Utrustade föremål - visades inte alls förr trots att totalen räknade dem */}
      {bonus.equipmentItems.map((it, i) => (
        <span key={i} className={`text-[9px] ${it.value > 0 ? "text-accent-green" : "text-accent-red"}`}>
          {it.kind === "weapon" ? "⚔" : it.kind === "misc" ? "💍" : "🛡"} {it.name} {it.value > 0 ? "+" : ""}{it.value}
        </span>
      ))}
    </div>
  );
}
