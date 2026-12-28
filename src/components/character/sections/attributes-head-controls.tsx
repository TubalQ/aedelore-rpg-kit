"use client";

import { useT } from "@/lib/i18n";
import type { AttributePoints } from "@/hooks/useAttributePoints";

interface AttributesHeadControlsProps {
  points: AttributePoints;
  locked: boolean;
  xpPointsAvailable: number;
  isDm: boolean;
}

/** The section head's right side: points left, or the XP spend mode's buttons, or the lock. */
export function AttributesHeadControls({ points, locked, xpPointsAvailable, isDm }: AttributesHeadControlsProps) {
  const { t } = useT();
  const { spendMode, pointsLeft, pointsAdded, freePointsTotal, canStartSpend, spendXp } = points;
  return (
    <div className="flex items-center gap-2">
      {!locked && !spendMode && !isDm && (
        <span className={`text-sm font-mono ${pointsLeft === 0 ? "text-text-faint" : "text-accent-gold"}`}>
          {t("attributes.pointsLeft", { left: pointsLeft, total: freePointsTotal })}
        </span>
      )}
      {spendMode ? (
        <>
          <span className="text-sm font-mono text-accent-gold">
            {t("attributes.spendProgress", { used: pointsAdded, total: xpPointsAvailable })}
          </span>
          <button
            onClick={points.confirmSpend}
            disabled={pointsAdded < 1 || spendXp.isPending}
            className="rounded bg-accent-gold/20 px-3 py-1 text-xs font-medium text-accent-gold hover:bg-accent-gold/30 disabled:opacity-50"
          >
            {t("common.confirm")}
          </button>
          <button
            onClick={points.cancelSpend}
            disabled={spendXp.isPending}
            className="rounded bg-bg-base px-3 py-1 text-xs text-text-muted hover:text-text-base disabled:opacity-50"
          >
            {t("common.cancel")}
          </button>
        </>
      ) : canStartSpend ? (
        <button
          onClick={points.startSpend}
          className="rounded bg-accent-gold/20 px-3 py-1 text-xs font-medium text-accent-gold hover:bg-accent-gold/30"
        >
          {t("attributes.spendXp", { count: xpPointsAvailable })}
        </button>
      ) : (
        locked && <span className="text-xs px-2 py-0.5 rounded-full bg-accent-gold/10 text-accent-gold">{t("common.locked")}</span>
      )}
    </div>
  );
}
