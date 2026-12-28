// ─── Void corruption - sourced from the active game system ───
//
// A meter on the character sheet, one step per stage. Step 0 is no stage,
// step n is the n-th stage. The stages and what they do are rules data (the
// voidCorruption kind, editable in /system-admin); the character stores only
// its step (`voidCorruption`), only the campaign's DM changes it, and from the
// stage where the DM takes over it is only lowered by releasing it to 0.

import type { Locale } from "@/lib/schemas/preferences";
import { labelIn, readerText, voidStageTexts } from "@/lib/i18n/game-texts";
import { activeTexts, getSystem } from "@/systems/runtime";
import type { VoidStageData } from "@/systems/types";

export type { VoidStageData } from "@/systems/types";

export function getVoidStages(): readonly VoidStageData[] {
  return getSystem().voidCorruption?.stages ?? [];
}

/** The highest step: one per stage. 0 when the system has no stages (meter off). */
export function voidCorruptionMax(stages: readonly VoidStageData[] = getVoidStages()): number {
  return stages.length;
}

/** A stored step inside the meter: a step above the stages (a stage removed since) reads as the last one. */
export function clampVoidCorruption(level: number, stages: readonly VoidStageData[] = getVoidStages()): number {
  if (!Number.isFinite(level)) return 0;
  return Math.max(0, Math.min(Math.trunc(level), voidCorruptionMax(stages)));
}

/** The stage a step stands for, or null at step 0. */
export function voidStageAt(level: number, stages: readonly VoidStageData[] = getVoidStages()): VoidStageData | null {
  const step = clampVoidCorruption(level, stages);
  return step > 0 ? stages[step - 1] : null;
}

/**
 * The stat bonuses a step gives, in the race bonus format ("+2 Insight"):
 * cumulative, so step n has the bonuses of stages 1 to n. Counted into the
 * attributes and skills by bonus-calc.ts.
 */
export function voidBonusesAt(level: number, stages: readonly VoidStageData[] = getVoidStages()): string[] {
  const step = clampVoidCorruption(level, stages);
  return stages.slice(0, step).flatMap((s) => s.bonuses ?? []);
}

/** The DM plays the character from a stage with gmTakesOver on. */
export function gmTakesOverAt(level: number, stages: readonly VoidStageData[] = getVoidStages()): boolean {
  const step = clampVoidCorruption(level, stages);
  return stages.slice(0, step).some((s) => s.gmTakesOver === true);
}

export interface LocalizedVoidStage {
  name: string;
  description: string;
  boon: string;
  abilityName: string;
  ability: string;
  price: string;
  gmTakesOver: boolean;
}

/** A stage's texts in the viewer's language; every other one falls back to the English base. */
export function localizeVoidStage(stage: VoidStageData, locale: Locale): LocalizedVoidStage {
  const texts = activeTexts("voidCorruption");
  return {
    name: labelIn(texts, stage.name, stage, locale).trim(),
    ...voidStageTexts(stage, readerText(texts, locale)),
    gmTakesOver: stage.gmTakesOver === true,
  };
}
