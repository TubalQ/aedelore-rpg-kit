// The bonuses of a race, class or religion, read the same way everywhere: the
// engine (parseBonuses), the worthiness a religion starts with, the sheet and
// the creation wizard, /api/game-data and the save check in /system-admin.
//
// An entry stores them in one of two forms (BonusList in systems/types.ts):
// the text lines it was seeded with ("+2 Strength", "Starting Gold: 10"), or
// the structured form { bonuses: [{ stat, value }], notes: [...] } the editor
// saves once the admin edits the entry. A line is a stat bonus when it has a
// sign, a whole number and a name; every other line is a note.

import type { BonusList, StatBonus, StructuredBonuses } from "@/systems/types";

/**
 * The stat a religion's bonus may raise or lower besides the attributes and
 * skills: the character's starting worthiness (computeStartingStats).
 */
export const WORTHINESS_BONUS_STAT = "Worthiness";

/**
 * A stat bonus line as the engine reads it: a sign, a whole number and a name
 * ("+2 Strength", "-1 Agility"; a negative bonus set in the system editor
 * applies too). The typographic minus (U+2212) counts
 * too. Any other line ("Starting Gold: 10", "HP Bonus: +5") is text and gives
 * null.
 */
export function parseStatBonus(line: string): { value: number; name: string } | null {
  const match = line.trim().match(/^([+\-−])(\d+)\s+(.+)$/);
  if (!match) return null;
  return { value: (match[1] === "+" ? 1 : -1) * parseInt(match[2], 10), name: match[3].trim() };
}

/**
 * A line that starts with a number and no sign ("2 Strength"). It reads as a
 * note, so it counts for nothing, which is why the save check refuses it.
 */
export function isUnsignedBonusLine(line: string): boolean {
  return /^\d+\s+\S/.test(line.trim());
}

/** Whether the bonuses are in the structured form. */
export function isStructuredBonuses(list: BonusList | undefined | null): list is StructuredBonuses {
  return !!list && !Array.isArray(list);
}

/**
 * The bonuses in the structured form. Text lines are split: a stat bonus line
 * becomes { stat, value }, any other line a note, word for word.
 */
export function readBonuses(list: BonusList | undefined | null): StructuredBonuses {
  if (!list) return { bonuses: [], notes: [] };
  if (isStructuredBonuses(list)) return list;
  const bonuses: StatBonus[] = [];
  const notes: string[] = [];
  for (const line of list) {
    const bonus = parseStatBonus(line);
    if (bonus) bonuses.push({ stat: bonus.name, value: bonus.value });
    else notes.push(line);
  }
  return { bonuses, notes };
}

/** A stat bonus as a line: "+2 Strength", "-1 Stealth", "+0 Luck" ("+1" while no stat is picked). */
export function formatStatBonus(bonus: StatBonus): string {
  return `${bonus.value >= 0 ? "+" : ""}${bonus.value} ${bonus.stat}`.trim();
}

/**
 * The bonuses as text lines, the form /api/game-data has always served (the
 * MCP reads them so). Lines come back as stored; the structured form gives
 * its stat bonuses first, then its notes.
 */
export function bonusLines(list: BonusList | undefined | null): string[] {
  if (!list) return [];
  if (!isStructuredBonuses(list)) return [...list];
  return [...list.bonuses.map(formatStatBonus), ...list.notes];
}

/** The stat bonuses that raise something, the ones the sheet and the creation wizard list. */
export function raisingBonuses(list: BonusList | undefined | null): StatBonus[] {
  return readBonuses(list).bonuses.filter((b) => b.value > 0);
}

/** The sum of the bonuses to one stat, its name compared without case ("Worthiness"). */
export function bonusTotalFor(list: BonusList | undefined | null, stat: string): number {
  const wanted = stat.toLowerCase();
  return readBonuses(list).bonuses.reduce((sum, b) => (b.stat.toLowerCase() === wanted ? sum + b.value : sum), 0);
}

/**
 * Races, classes or religions with their bonuses as text lines, whichever
 * form an entry is stored in: the shape /api/game-data has always served
 * (the MCP joins the lines).
 */
export function withBonusLines<T extends { bonuses: BonusList }>(def: {
  names: readonly string[];
  data: Readonly<Record<string, T>>;
}): { names: readonly string[]; data: Record<string, Omit<T, "bonuses"> & { bonuses: string[] }> } {
  return {
    names: def.names,
    data: Object.fromEntries(Object.entries(def.data).map(([name, entry]) => [name, { ...entry, bonuses: bonusLines(entry.bonuses) }])),
  };
}
