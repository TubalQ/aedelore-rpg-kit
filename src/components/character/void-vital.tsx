"use client";

import { useT } from "@/lib/i18n";
import { clampVoidCorruption, getVoidStages, gmTakesOverAt, localizeVoidStage, voidStageAt } from "@/lib/domain/void-corruption";
import { VoidReleaseButton } from "@/components/campaign/void-release-button";
import type { CountedVoidBonuses } from "@/lib/domain/bonus-calc";
import { VoidStageLadder } from "./void-stage-ladder";

export interface VoidDmAdjust {
  /** +1 raises, -1 lowers; counted on the stored value by the DM endpoint. */
  onAdjust: (delta: number) => void;
  /** Releases the character to 0 from any stage (releaseVoidCorruption), after the DM confirms. */
  onRelease: () => void;
  /** The character's name, so the release question says whom it releases. */
  name?: string;
  pending: boolean;
}

interface VoidVitalProps {
  /** The stored step (CharacterData.voidCorruption). */
  level: number;
  /** Only the campaign's DM gets the buttons; everyone else sees the value. */
  dmAdjust?: VoidDmAdjust;
  /** What the stats count now (countedVoidBonuses), so the ladder agrees with them while shifted. */
  bonuses?: CountedVoidBonuses;
}

// The Void corruption meter among the vitals at the top of the sheet: one
// segment per stage of the game data, the current stage's name, and the ladder
// of every stage with what it brings (void-stage-ladder.tsx), in the viewer's
// language. The DM also steps it and can release it to 0. A system without
// stages shows nothing.
export function VoidVital({ level, dmAdjust, bonuses }: VoidVitalProps) {
  const { t, locale } = useT();
  const stages = getVoidStages();
  if (stages.length === 0) return null;

  const max = stages.length;
  const step = clampVoidCorruption(level, stages);
  const current = voidStageAt(step, stages);
  const stage = current ? localizeVoidStage(current, locale) : null;
  const stepText = t("void.step", { step, max });
  // From the stage where the DM takes over the step is only released to 0.
  const final = gmTakesOverAt(step, stages);
  const label = t("void.title");
  const value = (
    <span className="cs-num text-[20px] text-text-base min-w-[52px] text-center">
      {step}
      <span className="text-[11px] text-text-faint">/{max}</span>
    </span>
  );

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] uppercase tracking-[0.16em] text-text-muted" style={{ fontFamily: "var(--font-heading)" }}>{label}</span>
        {dmAdjust ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="cs-step"
              aria-label={t("void.lower")}
              disabled={dmAdjust.pending || step === 0 || final}
              title={final ? t("void.final") : undefined}
              onClick={() => dmAdjust.onAdjust(-1)}
            >
              −
            </button>
            {value}
            <button
              type="button"
              className="cs-step"
              aria-label={t("void.raise")}
              disabled={dmAdjust.pending || step === max}
              onClick={() => dmAdjust.onAdjust(1)}
            >
              +
            </button>
          </div>
        ) : (
          value
        )}
      </div>

      <div
        className="cs-pips"
        role="meter"
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={step}
        aria-valuetext={stage ? `${stepText}: ${stage.name}` : stepText}
        aria-label={t("void.meter", { step, max })}
      >
        {stages.map((s, i) => (
          <div
            key={`${i}-${s.name}`}
            className="cs-pip"
            title={localizeVoidStage(s, locale).name}
            style={i < step ? { background: "var(--cs-arcana)", borderColor: "var(--cs-arcana)" } : undefined}
          />
        ))}
      </div>

      <p className={stage ? "text-sm font-semibold text-accent-purple" : "text-sm text-text-muted"}>
        {stage ? stage.name : t("void.untouched")}
      </p>

      {dmAdjust && final && <p className="text-xs text-text-faint">{t("void.final")}</p>}
      {dmAdjust && <VoidReleaseButton level={step} disabled={dmAdjust.pending} onRelease={dmAdjust.onRelease} name={dmAdjust.name} />}

      <VoidStageLadder stages={stages} step={step} bonuses={bonuses} />

      {!dmAdjust && <p className="text-xs text-text-faint">{t("void.dmOnly")}</p>}
    </div>
  );
}
