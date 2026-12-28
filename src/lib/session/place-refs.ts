import type { PlaceRef, SessionData } from "@/lib/schemas/session";
import { toPlaceRef } from "@/lib/schemas/tolerant";

// Links to a place carry the id of its stash entry next to the name (a
// PlaceRef). The name stays in the link for display and for code that knows
// only names. The ref counts only while its name is the link's name: code
// that knows only names may have changed the name and left the ref behind,
// and then the name decides, as it always did.
//
// - Saving (linkPlaceRefs): a link that has a ref keeps it, and takes the
//   place's current name. A link without one gets the id of the stash place
//   with exactly that name (place names are unique in a campaign). No such
//   place: it stays a name. A link to a place the session has its own copy of
//   (a visit stored before places were in the stash, see ownPlaceNames) gets
//   no ref: it is that visit's place until the data migration links both.
// - Reading (withCurrentPlaceNames): a link with a ref shows the place's
//   current name.
// - Renaming a place (syncPlaceInSession): every visit and every link with
//   its id takes the new name, so stored data reads right for code that
//   knows only names too.
// - The scene plan (placeResolver): a link and a visit are the same place
//   when they have the same id, or else the same name.
//
// Read-alouds, events and turning points link to a place only when their
// linkedType is "place"; their ref is null otherwise.
//
// This works on stored session data as it is (unparsed JSON) as well as on
// parsed data, and changes nothing else in the lists.

type Raw = Record<string, unknown>;

const isObject = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** A name as a link matches it: trimmed, in any case. */
export const linkName = (s: string): string => s.trim().toLowerCase();

/** Every place link in session data: the list, the name field and the ref next to it. */
export const PLACE_LINKS = [
  { key: "encounters", field: "location", ref: "locationRef" },
  { key: "npcs", field: "plannedLocation", ref: "plannedLocationRef" },
  { key: "items", field: "plannedLocation", ref: "plannedLocationRef" },
  { key: "equipment", field: "plannedLocation", ref: "plannedLocationRef" },
  // Only an element whose linkedType is "place".
  { key: "readAloud", field: "linkedTo", ref: "linkedRef" },
  { key: "eventLog", field: "linkedTo", ref: "linkedRef" },
  { key: "turningPoints", field: "linkedTo", ref: "linkedRef" },
] as const;
export type PlaceLink = (typeof PLACE_LINKS)[number];
export type PlaceLinkKey = PlaceLink["key"];

/** The lists whose planned location may also be a scene (encounter) name; the scene wins. */
const SCENE_OR_PLACE: ReadonlySet<PlaceLinkKey> = new Set(["npcs", "items", "equipment"]);

/** Whether a list element links to a place at all (a read-aloud may link to an NPC or a scene). */
function isPlaceLink(link: PlaceLink, el: Raw): boolean {
  return link.field !== "linkedTo" || el.linkedType === "place";
}

/** Whether `ref` still stands for the link's name `name`. */
export function refHolds(name: string, ref: PlaceRef | null | undefined): ref is PlaceRef {
  return !!ref && name.trim() !== "" && ref.name.trim() === name.trim();
}

/** The ref of a place link element, when it still holds (see refHolds). */
export function heldRef(link: PlaceLink, el: unknown): PlaceRef | null {
  if (!isObject(el) || !isPlaceLink(link, el)) return null;
  const ref = toPlaceRef(el[link.ref]);
  return refHolds(str(el[link.field]), ref) ? ref : null;
}

/** A stash place as links see it: its id and name. */
export type PlaceEntry = { id: number; name: string };

/**
 * The names (as links match them) of the session's own copies of a place:
 * visits without a stash entry, from before places were in the stash, whose
 * name no visit with an entry has. A link with one of these names is that
 * visit's place, not the stash place of the same name; linking it by id would
 * move it away from the visit when the stash place is renamed.
 */
export function ownPlaceNames(visits: unknown): Set<string> {
  const list: unknown[] = Array.isArray(visits) ? visits : [];
  const names = (stashed: boolean): string[] =>
    list.filter((p): p is Raw => isObject(p) && (typeof p.stashId === "number") === stashed).map((p) => linkName(str(p.name))).filter(Boolean);
  const visited = new Set(names(true));
  return new Set(names(false).filter((n) => !visited.has(n)));
}

/**
 * The patch with every place link in it linked to its stash place (see the
 * top of this file). `sceneNames` are the session's encounter names: a
 * planned location with one of them is that scene, not a place. `visits` are
 * the session's visits as they are after the save: a link to one of its own
 * copies of a place gets no ref (ownPlaceNames).
 */
export function linkPlaceRefs(patch: Raw, places: readonly PlaceEntry[], sceneNames: readonly string[], visits: unknown = []): Raw {
  const byId = new Map(places.map((p) => [p.id, p]));
  const byName = new Map(places.map((p) => [linkName(p.name), p]));
  const scenes = new Set(sceneNames.map(linkName).filter(Boolean));
  const own = ownPlaceNames(visits);
  const out: Raw = { ...patch };
  for (const link of PLACE_LINKS) {
    const list = patch[link.key];
    if (!Array.isArray(list)) continue;
    out[link.key] = list.map((el) => {
      if (!isObject(el)) return el;
      const name = str(el[link.field]);
      if (!isPlaceLink(link, el) || !name.trim() || own.has(linkName(name))) return el[link.ref] === null ? el : { ...el, [link.ref]: null };
      const held = heldRef(link, el);
      const entry = held ? byId.get(held.id) : undefined;
      if (entry) return { ...el, [link.field]: entry.name, [link.ref]: { id: entry.id, name: entry.name } };
      const named = SCENE_OR_PLACE.has(link.key) && scenes.has(linkName(name)) ? undefined : byName.get(linkName(name));
      return { ...el, [link.ref]: named ? { id: named.id, name } : null };
    });
  }
  return out;
}

/**
 * Session data with each place link that has a ref showing the place's
 * current name. Any lists of session data will do, also a list's elements
 * with only some of their fields (a session summary's scenes).
 */
export function withCurrentPlaceNames<T extends Partial<Record<PlaceLinkKey, readonly unknown[]>>>(data: T, names: ReadonlyMap<number, string>): T {
  if (names.size === 0) return data;
  const out: Raw = { ...data };
  let changed = false;
  for (const link of PLACE_LINKS) {
    const list = (data as Raw)[link.key];
    if (!Array.isArray(list)) continue;
    let listChanged = false;
    const next = list.map((el) => {
      const ref = heldRef(link, el);
      const now = ref ? names.get(ref.id) : undefined;
      if (!ref || now === undefined || now === str((el as Raw)[link.field])) return el;
      listChanged = true;
      return { ...(el as Raw), [link.field]: now, [link.ref]: { id: ref.id, name: now } };
    });
    if (listChanged) {
      out[link.key] = next;
      changed = true;
    }
  }
  return changed ? (out as T) : data;
}

/**
 * What a change of stash place `stashId` to `content` changes in one
 * session's data: every visit carries its name and description, and every
 * link with its id its name. A visit whose name is cleared is being renamed
 * in an editor and is left as it is. Returns only the keys that change.
 */
export function syncPlaceInSession(data: Raw, stashId: number, content: { name: string; description: string }): Raw {
  const out: Raw = {};
  const visits: unknown[] = Array.isArray(data.places) ? data.places : [];
  const takes = (p: unknown): p is Raw => isObject(p) && p.stashId === stashId && str(p.name).trim() !== "";
  if (visits.some((p) => takes(p) && (p.name !== content.name || p.description !== content.description))) {
    out.places = visits.map((p) => (takes(p) ? { ...p, name: content.name, description: content.description } : p));
  }
  for (const link of PLACE_LINKS) {
    const list = data[link.key];
    if (!Array.isArray(list)) continue;
    const moves = (el: unknown): el is Raw => heldRef(link, el)?.id === stashId && str((el as Raw)[link.field]) !== content.name;
    if (!list.some(moves)) continue;
    out[link.key] = list.map((el) => (moves(el) ? { ...el, [link.field]: content.name, [link.ref]: { id: stashId, name: content.name } } : el));
  }
  return out;
}

/** Whether session data visits stash place `stashId` or links to it by id. */
export function usesPlace(data: Raw, stashId: number): boolean {
  const visits: unknown[] = Array.isArray(data.places) ? data.places : [];
  if (visits.some((p) => isObject(p) && p.stashId === stashId)) return true;
  return PLACE_LINKS.some((link) => {
    const list = data[link.key];
    return Array.isArray(list) && list.some((el) => heldRef(link, el)?.id === stashId);
  });
}

/** How the scene plan tells places apart: by id, else by name. "" is no place. */
export type PlaceResolver = {
  link: (name: string, ref: PlaceRef | null | undefined) => string;
  visit: (place: { stashId: number | null; name: string }) => string;
};

/**
 * Place keys for one session. A link and a visit are the same place when they
 * have the same id; a link or a visit without one is the place of that name,
 * the visit's id when a visit in the session has the name and an id.
 */
export function placeResolver(visits: readonly { stashId: number | null; name: string }[]): PlaceResolver {
  const ids = new Set<number>();
  const idByName = new Map<string, number>();
  for (const v of visits) {
    if (v.stashId === null) continue;
    ids.add(v.stashId);
    const n = linkName(v.name);
    if (n && !idByName.has(n)) idByName.set(n, v.stashId);
  }
  const byName = (name: string): string => {
    const n = linkName(name);
    if (!n) return "";
    const id = idByName.get(n);
    return id !== undefined ? `#${id}` : `=${n}`;
  };
  return {
    link: (name, ref) => (refHolds(name, ref) && ids.has(ref.id) ? `#${ref.id}` : byName(name)),
    visit: (place) => (place.stashId !== null ? `#${place.stashId}` : byName(place.name)),
  };
}

/**
 * Gives the place links of the editor's copy the ref the server linked them
 * to: a link without a ref that holds takes the saved one at the same index
 * when it has the same name there.
 */
export function adoptPlaceRefs<T extends Partial<SessionData>>(local: T, saved: Partial<SessionData>): T {
  const out: Raw = { ...local };
  let changed = false;
  for (const link of PLACE_LINKS) {
    const mine = (local as Raw)[link.key];
    const theirs = (saved as Raw)[link.key];
    if (!Array.isArray(mine) || !Array.isArray(theirs)) continue;
    let listChanged = false;
    const next = mine.map((el, i) => {
      if (!isObject(el) || heldRef(link, el)) return el;
      const ref = heldRef(link, theirs[i]);
      if (!ref || !refHolds(str(el[link.field]), ref)) return el;
      listChanged = true;
      return { ...el, [link.ref]: ref };
    });
    if (listChanged) {
      out[link.key] = next;
      changed = true;
    }
  }
  return changed ? (out as T) : local;
}
