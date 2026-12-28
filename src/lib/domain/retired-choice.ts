// ─── Retired classes and religions ───────────────
//
// A class or religion the game data marks `retired` stays in the game for the
// characters that already have it: their sheet, abilities, spells, rests and
// levels work as before, and a save that keeps it goes through. Only a new
// choice of one is refused: creating a character with it, or a save, the
// race-class route or the MCP changing a character into it.

import { isRetiredClass } from "@/lib/domain/classes";
import { isRetiredReligion } from "@/lib/domain/religions";

/** What a character has or gets: its class and its religion. */
export type ClassAndReligion = { class: string | null; religion: string | null };

/** The retired class or religion a choice takes up, or null when it takes up none. */
export type RetiredChoice = { kind: "class" | "religion"; name: string };

/**
 * The retired class or religion `after` changes into from `before`: one it
 * already had is no new choice and passes. The class is checked first.
 */
export function retiredChoice(after: ClassAndReligion, before: ClassAndReligion): RetiredChoice | null {
  if (after.class !== null && after.class !== before.class && isRetiredClass(after.class)) return { kind: "class", name: after.class };
  if (after.religion !== null && after.religion !== before.religion && isRetiredReligion(after.religion)) {
    return { kind: "religion", name: after.religion };
  }
  return null;
}


/** One choice in a select: a name, marked when it is retired. */
export type ChoiceOption = { name: string; retired: boolean };

/**
 * The names a select offers: the choosable ones, and the current value
 * too when it is retired, marked, so a character that has it still shows it
 * and keeps it, but nobody can pick it anew.
 */
export function choiceOptions(choosable: readonly string[], current: string | null | undefined, isRetired: (name: string) => boolean): ChoiceOption[] {
  const options = choosable.map((name) => ({ name, retired: false }));
  if (current && !choosable.includes(current) && isRetired(current)) options.push({ name: current, retired: true });
  return options;
}
