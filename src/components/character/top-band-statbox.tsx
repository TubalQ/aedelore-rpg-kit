"use client";

import { useState } from "react";
import type { CharacterData } from "@/lib/schemas/character";
import { computeTotalAc } from "@/lib/domain/armor";
import { getRules } from "@/lib/domain/rules";
import {
  ladderStartsOpen,
  lockedStepCount,
  stepWorthiness,
  worthinessColor,
  worthinessDescKey,
  worthinessText,
} from "@/lib/character/top-band";
import { useT } from "@/lib/i18n";
import { ChevronRight } from "lucide-react";
import { ProgressionSection, type DmLock } from "./sections/progression";

interface TopBandStatboxProps {
  characterId: number;
  data: CharacterData;
  xp: number;
  xpSpent: number;
  raceClassLocked: boolean;
  attributesLocked: boolean;
  abilitiesLocked: boolean;
  inCampaign: boolean;
  locksDmHeld: boolean;
  dmLock?: DmLock;
  /** In a campaign only its DM changes Worthiness: no buttons, a note instead. */
  worthinessReadOnly: boolean;
  onChange: (partial: Partial<CharacterData>) => void;
}

/** The band's stat box: AC, worthiness, XP, and the progression drawer. */
export function TopBandStatbox({
  characterId,
  data,
  xp,
  xpSpent,
  raceClassLocked,
  attributesLocked,
  abilitiesLocked,
  inCampaign,
  locksDmHeld,
  dmLock,
  worthinessReadOnly,
  onChange,
}: TopBandStatboxProps) {
  const { t } = useT();
  const locks = [raceClassLocked, attributesLocked, abilitiesLocked];
  const [ladderOpen, setLadderOpen] = useState(() => ladderStartsOpen(xp, xpSpent, locks));

  const totalAc = computeTotalAc(data.equippedArmor);
  const xpAvailable = xp - xpSpent;
  const lockedSteps = lockedStepCount(locks);
  const hasRaceAndClass = !!data.race && !!data.class;
  const worthinessRange = getRules().worthiness;

  return (
    <div className="cs-statbox">
      <div className="row"><span className="k">{t("equipment.totalAc")}</span><span className="v">{totalAc}</span></div>
      <div className="row">
        <span className="k">{t("overview.worthiness")}</span>
        <span className="flex items-center gap-2">
          {!worthinessReadOnly && (
            <button className="cs-mini-step border border-border text-text-faint text-xs hover:text-[color:var(--cs-gold-bright)] hover:border-[color:var(--cs-gold-rule)]" aria-label={`${t("common.decrease")} ${t("overview.worthiness")}`} disabled={data.worthiness <= worthinessRange.min} onClick={() => onChange({ worthiness: stepWorthiness(data.worthiness, -1, worthinessRange) })}>−</button>
          )}
          <span className="cs-num text-[22px]" style={{ color: worthinessColor(data.worthiness) }}>{worthinessText(data.worthiness)}</span>
          {!worthinessReadOnly && (
            <button className="cs-mini-step border border-border text-text-faint text-xs hover:text-[color:var(--cs-gold-bright)] hover:border-[color:var(--cs-gold-rule)]" aria-label={`${t("common.increase")} ${t("overview.worthiness")}`} disabled={data.worthiness >= worthinessRange.max} onClick={() => onChange({ worthiness: stepWorthiness(data.worthiness, 1, worthinessRange) })}>+</button>
          )}
        </span>
      </div>
      <div className="px-3.5 pb-2.5 pt-0 text-[11px] italic leading-snug" style={{ color: worthinessColor(data.worthiness), borderBottom: "1px solid var(--cs-line-soft)" }}>{t(worthinessDescKey(data.worthiness))}{worthinessReadOnly && <span className="block not-italic text-[10px] text-[color:var(--cs-fainter)]">{t("overview.worthinessDmOnly")}</span>}</div>
      <div className="row"><span className="k">{t("progression.available")} XP</span><span className="v gold">{xpAvailable}</span></div>
      <div className="px-3.5 pb-2.5 text-[10px] text-[color:var(--cs-fainter)] cs-num">
        {t("progression.xp")} {xp} · {t("progression.spent")} {xpSpent} · {lockedSteps}/3 {t("common.locked").toLowerCase()}
      </div>
      <div className="border-t border-[color:var(--cs-line-soft)]">
        <button
          className="w-full text-left px-3.5 py-2.5 flex justify-between items-center text-[10px] uppercase tracking-[0.2em] text-accent-gold-dim hover:text-[color:var(--cs-gold-bright)]"
          style={{ fontFamily: "var(--font-heading)" }}
          aria-expanded={ladderOpen}
          onClick={() => setLadderOpen((o) => !o)}
        >
          <span>{t("progression.title")}{xpAvailable > 0 && <span className="text-accent-gold"> · {xpAvailable} XP</span>}</span>
          <ChevronRight size={14} className="transition-transform" style={{ transform: ladderOpen ? "rotate(90deg)" : "none" }} />
        </button>
        {ladderOpen && (
          <div className="px-2 pb-3">
            <ProgressionSection
              characterId={characterId}
              raceClassLocked={raceClassLocked}
              attributesLocked={attributesLocked}
              abilitiesLocked={abilitiesLocked}
              xp={xp}
              xpSpent={xpSpent}
              hasRaceAndClass={hasRaceAndClass}
              inCampaign={inCampaign}
              locksDmHeld={locksDmHeld}
              dmLock={dmLock}
            />
          </div>
        )}
      </div>
    </div>
  );
}
