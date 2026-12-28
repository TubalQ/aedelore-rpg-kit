// ─── Classes - sourced from the active game system ──────
//
// Class data now lives in src/systems/<system>/classes.json
// and is selected by the active system. This module keeps the
// SAME public API (CLASSES, CLASS_NAMES, CharacterClass,
// ClassData) so every consumer - character creation, spells,
// bonus-calc, the MCP export - is unchanged.

import { getSystem, liveRecord, liveArray } from "@/systems/runtime";
import type { ClassData } from "@/systems/types";

export type { ClassData } from "@/systems/types";

// Class names are data now, so this is a string rather than a
// compile-time literal union. Consumers already cast
// `data.class as CharacterClass`, so this is source-compatible.
export type CharacterClass = string;

export const CLASSES: Readonly<Partial<Record<string, ClassData>>> =
  liveRecord((s) => s.classes.data);

export const CLASS_NAMES: readonly string[] = liveArray((s) => s.classes.names);

/**
 * A retired class: it stays in the game for the characters that
 * already have it (their sheet, abilities, spells and level work as before),
 * but no new choice can pick it. Own keys only, as liveRecord reads them.
 */
export function isRetiredClass(name: string | null | undefined): boolean {
  if (typeof name !== "string") return false;
  const data = getSystem().classes.data;
  return Object.hasOwn(data, name) && data[name].retired === true;
}

/** The classes a new choice may pick: every class that is not retired. */
export const CHOOSABLE_CLASS_NAMES: readonly string[] = liveArray((s) =>
  s.classes.names.filter((n) => !(Object.hasOwn(s.classes.data, n) && s.classes.data[n].retired === true)),
);
