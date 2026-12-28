// How a drink from the sheet's Use button reads in its toast: what the
// potion gave, with the roll ("Healing Potion: +7 HP (1D10: 7)"), or, for a
// potion that only takes one, how many are left.

import type { TranslationKey } from "@/lib/i18n";
import type { RestChange } from "@/lib/domain/rest";

type T = (key: TranslationKey, vars?: Record<string, string | number>) => string;

const FIELD_LABELS: Partial<Record<RestChange["field"], TranslationKey>> = { hp: "overview.hp", arcana: "overview.arcana" };

/** The toast after a drink: `potion` is its name in the reader's language, `left` the count after it. */
export function potionUseSummary(potion: string, changes: readonly RestChange[], left: number, t: T): string {
  const lines = changes.flatMap((c) => {
    const key = FIELD_LABELS[c.field];
    if (!key || c.to === null) return [];
    const vars = { gain: c.to - c.from, label: t(key) };
    return [c.rolled !== undefined ? t("potions.usedLineRolled", { ...vars, dice: c.dice ?? "", rolled: c.rolled }) : t("potions.usedLine", vars)];
  });
  if (lines.length === 0) return t("potions.usedOnly", { potion, left });
  return t("potions.used", { potion, changes: lines.join(", ") });
}
