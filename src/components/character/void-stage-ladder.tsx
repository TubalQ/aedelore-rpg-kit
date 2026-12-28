"use client";

import { ChevronRight } from "lucide-react";
import { useT, type TranslationKey } from "@/lib/i18n";
import { tBonus } from "@/lib/i18n/game-terms";
import { localizeVoidStage, voidBonusesAt, type VoidStageData } from "@/lib/domain/void-corruption";
import type { CountedVoidBonuses } from "@/lib/domain/bonus-calc";
import { cn } from "@/lib/utils/cn";

interface VoidStageLadderProps {
  stages: readonly VoidStageData[];
  /** The character's step, inside the meter (0 to stages.length). */
  step: number;
  /** What the stats count now (countedVoidBonuses); without it, every bonus of the step. */
  bonuses?: CountedVoidBonuses;
}

type Status = "reached" | "current" | "ahead";
const STATUS_KEY: Record<Status, TranslationKey> = {
  reached: "void.statusReached",
  current: "void.statusCurrent",
  ahead: "void.statusAhead",
};

// Every stage of Void corruption on the sheet, in order, so the player sees
// what each step brings before it comes: the stage's description, boon, stat
// bonuses (counted into the stats on their own), Void ability and price, in
// the viewer's language. The whole ladder folds closed, so the top band stays
// short during play. Each stage says in words whether it is reached, the
// current one or ahead, the current one is marked aria-current and open, and
// the others open on demand. While an active form sets a stat, the line says
// which Void bonuses the form sets aside, as the stats do (bonus-calc.ts).
export function VoidStageLadder({ stages, step, bonuses }: VoidStageLadderProps) {
  const { t, locale } = useT();
  if (stages.length === 0) return null;
  const term = "text-[11px] uppercase tracking-[0.16em] text-text-faint";
  const now = bonuses ?? { counted: voidBonusesAt(step, stages), overridden: [] };
  const counted = now.counted.map((b) => tBonus(b, locale));
  const overridden = now.overridden.map((b) => tBonus(b, locale));
  const chevron = "shrink-0 text-text-faint transition-transform";

  return (
    <details className="group/ladder">
      <summary
        className="flex cursor-pointer list-none items-center gap-1.5 py-1 text-[10px] uppercase tracking-[0.2em] text-accent-gold-dim pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden"
        style={{ fontFamily: "var(--font-heading)" }}
      >
        <ChevronRight size={12} aria-hidden="true" className={cn(chevron, "group-open/ladder:rotate-90")} />
        {t("void.stages")}
      </summary>
      <div className="space-y-1.5 pt-1">
        {counted.length > 0 && (
          <p className="text-xs text-text-muted">
            {t("void.bonusesNow")}: <span className="text-accent-purple">{counted.join(", ")}</span>
          </p>
        )}
        {overridden.length > 0 && <p className="text-xs text-text-faint">{t("void.formOverrides", { bonuses: overridden.join(", ") })}</p>}
        <ol className="space-y-1">
          {stages.map((data, i) => {
            const n = i + 1;
            const status: Status = n < step ? "reached" : n === step ? "current" : "ahead";
            const stage = localizeVoidStage(data, locale);
            const own = (data.bonuses ?? []).map((b) => tBonus(b, locale));
            return (
              <li
                key={`${i}-${data.name}`}
                aria-current={status === "current" ? "step" : undefined}
                className={cn(
                  "border",
                  status === "current" ? "border-accent-purple/60 bg-accent-purple/10" : "border-[color:var(--cs-line-soft)]",
                  status === "ahead" && "opacity-80",
                )}
              >
                <details className="group" open={status === "current"}>
                  <summary className="flex cursor-pointer list-none items-baseline gap-2 px-3 py-2 text-sm [&::-webkit-details-marker]:hidden">
                    <ChevronRight size={12} aria-hidden="true" className={cn(chevron, "self-center group-open:rotate-90")} />
                    <span className={cn("flex-1", status === "ahead" ? "text-text-muted" : "font-semibold text-accent-purple")}>
                      {t("void.stepName", { step: n, name: stage.name })}
                    </span>
                    <span className="shrink-0 text-[11px] uppercase tracking-[0.12em] text-text-faint">{t(STATUS_KEY[status])}</span>
                  </summary>
                  <div className="space-y-2 px-3 pb-3 text-sm">
                    {stage.description && <p className="italic leading-relaxed text-text-muted">{stage.description}</p>}
                    <dl className="space-y-2">
                      {stage.boon && (
                        <div>
                          <dt className={term}>{t("void.boon")}</dt>
                          <dd className="leading-relaxed text-text-base">{stage.boon}</dd>
                        </div>
                      )}
                      {own.length > 0 && (
                        <div>
                          <dt className={term}>{t("void.bonuses")}</dt>
                          <dd className="leading-relaxed text-text-base">{own.join(", ")}</dd>
                        </div>
                      )}
                      <div>
                        <dt className={term}>{t("void.ability")}</dt>
                        <dd className="leading-relaxed text-text-base">
                          {stage.abilityName && <span className="font-semibold">{stage.abilityName}. </span>}
                          {stage.ability}
                        </dd>
                      </div>
                      {stage.price && (
                        <div>
                          <dt className={term}>{t("void.price")}</dt>
                          <dd className="leading-relaxed text-text-base">{stage.price}</dd>
                        </div>
                      )}
                    </dl>
                  </div>
                </details>
              </li>
            );
          })}
        </ol>
      </div>
    </details>
  );
}
