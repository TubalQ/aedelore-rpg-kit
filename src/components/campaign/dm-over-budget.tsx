"use client";

import type { CampaignCharacter } from "@/lib/db/queries/campaigns";
import { pointsOverBudget } from "@/lib/character/creation-budget";
import { getFreePointsTotal, getXpPerPoint } from "@/lib/domain/attributes";
import { useT } from "@/lib/i18n";

/** The points the character holds past its free points and what its spent XP bought. */
function overBudget(char: CampaignCharacter): ReturnType<typeof pointsOverBudget> {
  return pointsOverBudget(char.data.attributes, char.data.skills, char.xpSpent, {
    freePointsTotal: getFreePointsTotal(),
    xpPerPoint: getXpPerPoint(),
  });
}

/**
 * The DM's mark on a character with more attribute and skill points than its
 * free points plus the points its spent XP bought: points given without XP,
 * for example by a DM in another campaign. Nothing when within the budget.
 */
export function DmOverBudget({ char, detail }: { char: CampaignCharacter; detail?: boolean }) {
  const { t } = useT();
  const over = overBudget(char);
  if (!over) return null;
  const note = t("campaign.overBudgetNote", {
    points: over.points,
    budget: over.budget,
    free: over.budget - over.bought,
    bought: over.bought,
  });
  if (detail) return <p className="rounded border border-accent-red/30 bg-accent-red/5 px-3 py-2 text-xs text-accent-red">{note}</p>;
  return (
    <span title={note} className="rounded-full bg-accent-red/10 px-2 py-0.5 text-xs text-accent-red">
      {t("campaign.overBudget")}
    </span>
  );
}
