import { normalizeStatName } from "@/lib/i18n/game-terms";
import type { PenaltySkill } from "./armor";
import { penaltySkill } from "./armor";

// How the equipment editors read and write an item's advantage ("+3 Stealth")
// and disadvantage ("-1 Stl, -1 Acro"). A string that does not follow the
// format comes back as unparseable, so the editor can show it as text instead
// of writing over it.

export interface AdvEntry {
  value: number; // positivt
  stat: string; // kanoniskt namn
}

export function parseAdvantages(raw: string): { entries: AdvEntry[]; unparseable: boolean } {
  if (!raw.trim()) return { entries: [], unparseable: false };
  const entries: AdvEntry[] = [];
  for (const part of raw.split(",")) {
    const match = part.trim().match(/^\+?(\d+)\s+(.+)$/);
    if (match) {
      entries.push({ value: parseInt(match[1]), stat: match[2] });
      continue;
    }
    // Rent statnamn (tidigare format utan värde) → tolka som +1
    const stat = normalizeStatName(part);
    if (stat) {
      entries.push({ value: 1, stat });
      continue;
    }
    return { entries: [], unparseable: true };
  }
  return { entries, unparseable: false };
}

export function serializeAdvantages(entries: AdvEntry[]): string {
  return entries.map((e) => `+${e.value} ${e.stat}`).join(", ");
}

// Färdigheterna och deras förkortningar ("Stl") läses ur speldatan
// (penaltySkills), samma tecken som armor-datat och aggregateDisadvantages
// använder.
export interface PenaltyEntry {
  value: number; // negativt
  token: string;
}

export function parsePenalties(raw: string): { entries: PenaltyEntry[]; unparseable: boolean } {
  if (!raw.trim()) return { entries: [], unparseable: false };
  const entries: PenaltyEntry[] = [];
  for (const part of raw.split(",")) {
    const match = part.trim().match(/^(-\d+)\s+(.+)$/);
    if (!match) return { entries: [], unparseable: true };
    entries.push({ value: parseInt(match[1]), token: match[2] });
  }
  return { entries, unparseable: false };
}

export function serializePenalties(entries: PenaltyEntry[]): string {
  return entries.map((e) => `${e.value} ${e.token}`).join(", ");
}

/**
 * The option a disadvantage token is shown as. Ett tecken som skriver ut
 * färdighetens namn ("-1 Stealth") visar samma val som förkortningen;
 * strängen ändras först när DM:n väljer om.
 */
export function penaltyOptionFor(options: readonly PenaltySkill[], token: string): PenaltySkill | undefined {
  return options.find((p) => p.token === token) ?? options.find((p) => p.skill === penaltySkill(token));
}
