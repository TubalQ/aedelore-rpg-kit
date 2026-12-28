"use client";

import type { ReactElement } from "react";
import { useT } from "@/lib/i18n";

// Förstorad, tappbar HP-stege (36x36 knappar). Ersätter de gamla 16px-knapparna.
export function HpStepper({
  hp,
  maxHp,
  broken,
  label,
  onDec,
  onInc,
}: {
  hp: number;
  maxHp: number;
  broken?: boolean;
  label: string;
  onDec: () => void;
  onInc: () => void;
}): ReactElement {
  const { t } = useT();
  const btn =
    "grid place-items-center h-9 w-9 shrink-0 rounded-md border border-border bg-bg-surface text-lg leading-none transition-colors active:scale-95";
  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        onClick={onDec}
        aria-label={`${t("common.decrease")} HP ${label}`}
        className={`${btn} text-accent-red hover:border-accent-red/60`}
      >
        −
      </button>
      <span className={`font-mono tabular-nums text-sm w-12 text-center ${broken ? "text-accent-red line-through" : "text-text-base"}`}>
        {hp}/{maxHp}
      </span>
      <button
        type="button"
        onClick={onInc}
        aria-label={`${t("common.increase")} HP ${label}`}
        className={`${btn} text-accent-green hover:border-accent-green/60`}
      >
        +
      </button>
    </div>
  );
}
