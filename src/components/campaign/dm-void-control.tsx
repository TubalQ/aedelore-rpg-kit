"use client";

import { Minus, Plus } from "lucide-react";
import { useT } from "@/lib/i18n";
import { clampVoidCorruption, getVoidStages, gmTakesOverAt, localizeVoidStage, voidStageAt } from "@/lib/domain/void-corruption";
import { cn } from "@/lib/utils/cn";
import { VoidReleaseButton } from "./void-release-button";

interface DmVoidControlProps {
  /** The stored step (CharacterData.voidCorruption). */
  level: number;
  disabled: boolean;
  /** +1 raises, -1 lowers (the DM endpoint's setVoidCorruption delta). Without it only the value shows. */
  onAdjust?: (delta: number) => void;
  /** Releases the character to 0 (releaseVoidCorruption), after the DM confirms. Without it no release button. */
  onRelease?: () => void;
  /** The character's name in the group's and buttons' labels, where several characters are listed. */
  name?: string;
  /** One row in the style of the play view's HP row, with a segment per stage. */
  compact?: boolean;
}

// The DM's Void corruption control: the step, the stage's name in the DM's
// language, a button to lower and one to raise (lowering stops at the stage
// where the DM takes over), and one to release the character to 0 from any
// stage. Used in the DM panel and, compact, in the party panel during play.
// A system without stages shows nothing.
export function DmVoidControl({ level, disabled, onAdjust, onRelease, name, compact = false }: DmVoidControlProps) {
  const { t, locale } = useT();
  const stages = getVoidStages();
  if (stages.length === 0) return null;
  const max = stages.length;
  const step = clampVoidCorruption(level, stages);
  const current = voidStageAt(step, stages);
  const stageName = current ? localizeVoidStage(current, locale).name : null;
  // From the stage where the DM takes over the step is only released to 0.
  const final = gmTakesOverAt(step, stages);
  const groupLabel = name ? t("play.voidGroup", { name }) : t("void.title");
  const lower = {
    "aria-label": name ? t("play.voidDown", { name }) : t("void.lower"),
    title: final ? t("void.final") : undefined,
    disabled: disabled || step === 0 || final,
    onClick: () => onAdjust?.(-1),
  };
  const raise = {
    "aria-label": name ? t("play.voidUp", { name }) : t("void.raise"),
    disabled: disabled || step === max,
    onClick: () => onAdjust?.(1),
  };

  if (compact) {
    const btn = "flex h-9 w-9 items-center justify-center rounded-lg border border-border text-accent-purple hover:bg-accent-purple/10 disabled:opacity-40";
    return (
      <div className="flex items-center gap-2" role="group" aria-label={groupLabel}>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex items-baseline justify-between gap-2">
            <span className="truncate text-xs text-text-muted">
              {t("void.title")}
              {stageName && <span className="text-accent-purple"> · {stageName}</span>}
            </span>
            <span className="shrink-0 font-mono text-xs text-text-muted">{step}/{max}</span>
          </div>
          <div className="flex h-1.5 gap-0.5" aria-hidden="true">
            {stages.map((s, i) => (
              <div key={`${i}-${s.name}`} className={cn("flex-1 rounded-full", i < step ? "bg-accent-purple" : "bg-bg-base")} />
            ))}
          </div>
        </div>
        {(onAdjust || onRelease) && (
          <div className="flex shrink-0 gap-1">
            {/* Left of the steppers, so − and + stay put when it appears at step 1. */}
            {onRelease && <VoidReleaseButton compact level={step} disabled={disabled} onRelease={onRelease} name={name} />}
            {onAdjust && (
              <>
                <button type="button" className={btn} {...lower}><Minus size={14} /></button>
                <button type="button" className={btn} {...raise}><Plus size={14} /></button>
              </>
            )}
          </div>
        )}
      </div>
    );
  }

  const btn = "rounded bg-accent-purple/10 px-3 py-2 text-xs text-accent-purple hover:bg-accent-purple/20 disabled:opacity-50";
  return (
    <div className="flex flex-wrap items-center gap-1" role="group" aria-label={groupLabel}>
      <span className="text-xs text-text-muted">
        {t("void.title")}: <span className="font-mono text-text-base">{step}/{max}</span>
        {stageName && <span className="text-accent-purple"> {stageName}</span>}
      </span>
      {onRelease && <VoidReleaseButton level={step} disabled={disabled} onRelease={onRelease} name={name} />}
      {onAdjust && (
        <>
          <button type="button" className={btn} {...lower}>−</button>
          <button type="button" className={btn} {...raise}>+</button>
        </>
      )}
    </div>
  );
}
