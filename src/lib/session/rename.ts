import type { SessionData, SessionPlace } from "@/lib/schemas/session";
import { STASH_PLACE_KEYS } from "@/lib/schemas/stash";

// Rename cascades in the session editor. Renaming a scene or an NPC
// moves what points at it by name, and so does renaming a visit that has no
// stash place yet; links to a stash place carry its id and need no cascade. The editor renames on every keystroke, so:
//
// - An empty old name is never a source. Unplaced content has an empty
//   location, so a cascade from "" pulled all of it into the first place or
//   scene that got a name.
// - Clearing a name to type a new one does not cascade to "". The old name is
//   remembered instead, and the cascade runs from it once the new name starts.
//   A cascade to "" made the content unplaced and it never came back.

export interface RenameStep {
  /** The name to move references from, or null for no cascade. */
  from: string | null;
  /** The name to remember while this entry has no name, or null to forget. */
  remember: string | null;
}

/** Decides one rename step. `remembered` is the name kept from when this entry was cleared. */
export function renameStep(oldName: string, newName: string, remembered: string | null): RenameStep {
  const old = oldName.trim() ? oldName : null;
  if (!newName.trim()) return { from: null, remember: old ?? remembered };
  const from = old ?? remembered;
  return { from: from !== null && from !== newName ? from : null, remember: null };
}

/**
 * Name remembered for one entry while it is cleared. Tied to the list length,
 * so an add or remove (which shifts indices) drops it rather than applying it
 * to another entry.
 */
export interface ClearedName {
  index: number;
  length: number;
  name: string;
}

export function rememberedFor(cleared: ClearedName | null, index: number, length: number): string | null {
  return cleared && cleared.index === index && cleared.length === length ? cleared.name : null;
}

/**
 * The session's visits after an edit of the one at `index`. The fields its
 * stash place holds (name, description) change on every visit of the same
 * place in the session too, so the editor shows what the save writes. Links
 * to the place follow by id (lib/session/place-refs.ts), so a rename moves
 * nothing else.
 */
export function editPlace(places: SessionPlace[], index: number, patch: Partial<SessionPlace>): SessionPlace[] {
  const stashId = places[index]?.stashId;
  const shared = Object.fromEntries(STASH_PLACE_KEYS.filter((k) => patch[k] !== undefined).map((k) => [k, patch[k]]));
  const copies = stashId !== null && stashId !== undefined && Object.keys(shared).length > 0;
  return places.map((p, i) => (i === index ? { ...p, ...patch } : copies && p.stashId === stashId ? { ...p, ...shared } : p));
}

/**
 * What renaming the visit at `index` from `from` to `to` moves when the visit
 * has no stash place yet (stored before places were in the stash): the links
 * to it by name. The same name may stand on several days; then only
 * links on the visit's day and time move, and a link without day and time
 * stays with the name still in use. Only the lists that change are returned,
 * the visits included.
 */
export function renameUnlinkedPlace(data: SessionData, index: number, from: string, to: string): Partial<SessionData> {
  const places = data.places.map((p, i) => (i === index ? { ...p, name: to } : p));
  const renamed = data.places[index];
  const sharedName = data.places.some((p, i) => i !== index && p.name === from);
  const sameSlot = (x: { day?: unknown; time?: unknown }): boolean => {
    if (!sharedName) return true;
    if (x.day == null && x.time == null) return false;
    return String(x.day ?? "") === String(renamed.day ?? "") && String(x.time ?? "") === String(renamed.time ?? "");
  };
  const moved = <T extends { day?: unknown; time?: unknown }>(arr: T[], match: (x: T) => boolean, fix: (x: T) => T): T[] | null => {
    const hit = (x: T) => match(x) && sameSlot(x);
    return arr.some(hit) ? arr.map((x) => (hit(x) ? fix(x) : x)) : null;
  };
  const atPlace = <T extends { plannedLocation: string; day?: unknown; time?: unknown }>(arr: T[]) =>
    moved(arr, (x) => x.plannedLocation === from, (x) => ({ ...x, plannedLocation: to }));
  // Only links to this place: linkedTo is shared by NPC and scene links too.
  const linkedToPlace = <T extends { linkedType: string | null; linkedTo: string; day?: unknown; time?: unknown }>(arr: T[]) =>
    moved(arr, (x) => x.linkedType === "place" && x.linkedTo === from, (x) => ({ ...x, linkedTo: to }));
  const changed: Partial<SessionData> = { places };
  const encounters = moved(data.encounters, (e) => e.location === from, (e) => ({ ...e, location: to }));
  if (encounters) changed.encounters = encounters;
  const npcs = atPlace(data.npcs);
  if (npcs) changed.npcs = npcs;
  const items = atPlace(data.items);
  if (items) changed.items = items;
  const equipment = atPlace(data.equipment);
  if (equipment) changed.equipment = equipment;
  const readAloud = linkedToPlace(data.readAloud);
  if (readAloud) changed.readAloud = readAloud;
  const eventLog = linkedToPlace(data.eventLog);
  if (eventLog) changed.eventLog = eventLog;
  const turningPoints = linkedToPlace(data.turningPoints);
  if (turningPoints) changed.turningPoints = turningPoints;
  return changed;
}
