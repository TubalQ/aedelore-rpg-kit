// What the game system editor's bonus field writes back. The editor reads a
// race's, class's or religion's bonuses in either stored form (readBonuses)
// and edits them as stat and value rows plus free-text notes. An edit saves
// the structured form, so an entry the admin does not touch keeps its text
// lines; a field kept as lines (the Void stages) gets lines back.

import { bonusLines, readBonuses } from "@/lib/domain/rule-bonuses";
import type { BonusList, StatBonus, StructuredBonuses } from "@/systems/types";

/** A signed amount with no stat ("+1"): a row of a field kept as lines whose stat is not picked yet. */
const UNFINISHED_BONUS = /^([+\-\u2212])(\d+)$/;

/** The bonuses as the editor shows them, whichever form they are stored in. */
export function editableBonuses(value: unknown): StructuredBonuses {
  if (Array.isArray(value)) {
    const read = readBonuses(value.filter((v): v is string => typeof v === "string"));
    const unfinished: StatBonus[] = [];
    const notes = read.notes.filter((note) => {
      const m = UNFINISHED_BONUS.exec(note.trim());
      if (m) unfinished.push({ stat: "", value: (m[1] === "+" ? 1 : -1) * Number(m[2]) });
      return !m;
    });
    return { bonuses: [...read.bonuses, ...unfinished], notes };
  }
  if (value && typeof value === "object") {
    const v = value as { bonuses?: unknown; notes?: unknown };
    return {
      bonuses: Array.isArray(v.bonuses) ? (v.bonuses as StatBonus[]) : [],
      notes: Array.isArray(v.notes) ? (v.notes as string[]) : [],
    };
  }
  return { bonuses: [], notes: [] };
}

/** The value to store after an edit: the structured form, or text lines when the field keeps lines. */
export function bonusesToStore(next: StructuredBonuses, asLines: boolean): BonusList {
  return asLines ? bonusLines(next) : next;
}

/** A typed amount as a whole number ("2.7" is 2, "" is 0): a bonus is never a fraction. */
export function wholeAmount(raw: string): number {
  const n = Number(raw);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}
