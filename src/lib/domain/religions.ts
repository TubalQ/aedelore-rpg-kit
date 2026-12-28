// ─── Religions - sourced from the active game system ────
//
// Religion data now lives in
// src/systems/<system>/religions.json and is selected by the
// active system. Keeps the SAME public API (RELIGIONS,
// RELIGION_NAMES, Religion, ReligionData) so every consumer
// is unchanged.

import { getSystem, liveRecord, liveArray } from "@/systems/runtime";
import type { ReligionData } from "@/systems/types";

export type { ReligionData } from "@/systems/types";

// Religion names are data now, so this is a string rather than
// a compile-time literal union. Consumers already cast
// `data.religion as Religion`, so this is source-compatible.
export type Religion = string;

export const RELIGIONS: Readonly<Record<string, ReligionData>> =
  liveRecord((s) => s.religions.data);

export const RELIGION_NAMES: readonly string[] =
  liveArray((s) => s.religions.names);

/**
 * A retired religion: the characters that already follow it keep it
 * and its bonuses, but no new choice can pick it. Own keys only.
 */
export function isRetiredReligion(name: string | null | undefined): boolean {
  if (typeof name !== "string") return false;
  const data = getSystem().religions.data;
  return Object.hasOwn(data, name) && data[name].retired === true;
}

/** The religions a new choice may pick: every religion that is not retired. */
export const CHOOSABLE_RELIGION_NAMES: readonly string[] = liveArray((s) =>
  s.religions.names.filter((n) => !(Object.hasOwn(s.religions.data, n) && s.religions.data[n].retired === true)),
);
