import type { SessionData } from "@/lib/schemas/session";
import type { TranslationKey } from "@/lib/i18n";
import type { SessionMeta } from "./reconcile";

export type SessionPatch = Record<string, unknown>;

// `data` is merged per key: two quick data patches within the debounce must
// not overwrite each other's keys (the first change would never be saved).
export function mergeSessionPatch(older: SessionPatch, newer: SessionPatch): SessionPatch {
  const merged: SessionPatch = { ...older, ...newer };
  if (older.data && newer.data) merged.data = { ...(older.data as object), ...(newer.data as object) };
  return merged;
}

/**
 * The patch without one data key, null when it held nothing else (the
 * autosave drops a data key the server refused). A patch without that data
 * key is returned as it is.
 */
export function withoutSessionDataKey(patch: SessionPatch, key: string): SessionPatch | null {
  const { data, ...meta } = patch;
  if (!data || typeof data !== "object" || !(key in data)) return patch;
  const { [key]: _dropped, ...rest } = data as Record<string, unknown>;
  const next: SessionPatch = Object.keys(rest).length > 0 ? { ...meta, data: rest } : meta;
  return Object.keys(next).length > 0 ? next : null;
}

/** Names for the session's lists in the "not saved, changed elsewhere" message. */
const CONFLICT_LABELS: Record<keyof SessionData, TranslationKey> = {
  hook: "session.hook",
  prolog: "session.prologue",
  npcs: "session.npcs",
  places: "session.places",
  encounters: "play.scenes",
  items: "session.items",
  equipment: "session.equipment",
  readAloud: "session.conflictReadAloud",
  eventLog: "session.eventLog",
  turningPoints: "session.turningPoints",
  dmNotes: "session.conflictNotes",
  sessionNotes: "session.conflictNotes",
};

/** The conflicting keys as the message names them: each label once, in order. */
export function conflictFields(keys: string[], t: (key: TranslationKey) => string): string {
  const labels = keys.map((k) => (k in CONFLICT_LABELS ? t(CONFLICT_LABELS[k as keyof SessionData]) : k));
  return [...new Set(labels)].join(", ");
}

export const metaOf = (s: { title: string | null; date: string | null; location: string | null; gameLocation: string | null }): SessionMeta => ({
  title: s.title ?? "",
  date: s.date ?? "",
  location: s.location ?? "",
  gameLocation: s.gameLocation ?? "",
});
