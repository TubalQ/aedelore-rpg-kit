import { PLACE_LINKS, heldRef, linkName } from "@/lib/session/place-refs";

// Making a campaign's places stash entries, the last step of putting places
// in the stash. Older data has a copy of a place in every session. A one-off
// data migration makes one place entry per name in each campaign: a place
// name means one place, and the
// stash holds it so (a unique index on the names).
//
// - A place that already has an entry (made on the stash page or by a new
//   visit since places are in the stash) keeps it, and its text, as it is.
// - Otherwise the entry is made from the visit in the session changed last
//   (one not in the trash before one that is): its name and description.
// - A visit whose description differs from its place's keeps its text in its
//   ownDescription, so no text is lost; day, time, visited, notes and who sees
//   it stay on every visit.
// - Every link to a place by name (an encounter's location, a planned
//   location, a read-aloud linked to a place) gets the place's id, also a link
//   to a place that only another session visits. A planned location that is
//   the name of a scene in its session stays the scene, and a name no place
//   has stays a name; the report counts both.
//
// Sessions in the trash and locked ones count as any other, so that they are
// right if they are restored or unlocked. This works on stored session data as
// it is (unparsed JSON) and changes only the visits and the place links.

type Raw = Record<string, unknown>;

/** `changedAt`: the session's last change (updated_at), in milliseconds. */
export type PlaceMergeSession = { id: number; sessionNumber: number; title: string; deleted: boolean; changedAt: number; data: Raw };
export type PlaceMergeEntry = { id: number; data: Raw };

export type PlaceText = { name: string; description: string };

/** One visit stored without a place entry. */
export type PlaceVisit = { sessionId: number; sessionNumber: number; index: number; text: PlaceText };

export type PlaceGroup = {
  /** The name key: the name, trimmed and in lower case (what --skip names). */
  key: string;
  visits: PlaceVisit[];
  /** The place's text: the entry's when it has one, else from the session changed last. */
  text: PlaceText;
  /** The entry the place has already, or null when one is made. */
  keep: number | null;
  /** How many of the visits keep a description of their own (it differs from the place's). */
  ownTexts: number;
};

/** What the migration does with the links of one campaign. */
export type LinkCounts = { linked: number; sceneNames: number; unknown: number };

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const isObject = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v);
export const placeKey = (name: string): string => linkName(name);
const textOf = (v: Raw): PlaceText => ({ name: str(v.name).trim(), description: str(v.description) });
const visitsOf = (s: PlaceMergeSession): unknown[] => (Array.isArray(s.data.places) ? s.data.places : []);

/** Whether a visit keeps a description of its own next to its place's. */
const ownText = (visit: PlaceText, place: PlaceText): boolean =>
  visit.description.trim() !== "" && visit.description.trim() !== place.description.trim();

/**
 * The groups of one campaign: the visits stored without a place entry (or
 * with an id that is no place of the campaign), grouped on their name.
 * Visits without a name are left out, and so are groups in `skip` (keys).
 */
export function planPlaceMerge(sessions: PlaceMergeSession[], entries: PlaceMergeEntry[], skip: ReadonlySet<string> = new Set()): PlaceGroup[] {
  const ids = new Set(entries.map((e) => e.id));
  const byKey = new Map(entries.map((e) => [placeKey(str(e.data.name)), e]));
  const groups = new Map<string, PlaceVisit[]>();
  for (const s of sessions) {
    visitsOf(s).forEach((v, index) => {
      if (!isObject(v) || (typeof v.stashId === "number" && ids.has(v.stashId))) return;
      const text = textOf(v);
      if (!text.name) return;
      const key = placeKey(text.name);
      groups.set(key, [...(groups.get(key) ?? []), { sessionId: s.id, sessionNumber: s.sessionNumber, index, text }]);
    });
  }

  const byId = new Map(sessions.map((s) => [s.id, s]));
  const out: PlaceGroup[] = [];
  for (const [key, visits] of groups) {
    if (skip.has(key)) continue;
    const entry = byKey.get(key);
    let text: PlaceText;
    if (entry) text = textOf(entry.data);
    else {
      // The session changed last that is not in the trash (moving a session
      // to the trash changes it too), else the one changed last of all; its last visit.
      const live = visits.filter((v) => !byId.get(v.sessionId)?.deleted);
      const pool = live.length > 0 ? live : visits;
      const changedAt = (v: PlaceVisit): number => byId.get(v.sessionId)?.changedAt ?? 0;
      const later = (a: PlaceVisit, b: PlaceVisit): boolean =>
        changedAt(b) !== changedAt(a) ? changedAt(b) > changedAt(a) : b.sessionNumber !== a.sessionNumber ? b.sessionNumber > a.sessionNumber : b.index > a.index;
      text = pool.reduce((a, b) => (later(a, b) ? b : a)).text;
    }
    out.push({ key, visits, text, keep: entry ? entry.id : null, ownTexts: visits.filter((v) => ownText(v.text, text)).length });
  }
  const first = (g: PlaceGroup): number => Math.min(...g.visits.map((v) => v.sessionNumber));
  return out.sort((a, b) => a.key.localeCompare(b.key) || first(a) - first(b));
}

/** The place id behind each name key: every entry of the campaign and every group (with the id it gets). */
export function placeIdsByKey(entries: PlaceMergeEntry[], groups: { key: string; id: number }[]): Map<string, number> {
  const out = new Map(entries.map((e) => [placeKey(str(e.data.name)), e.id]));
  for (const g of groups) out.set(g.key, g.id);
  return out;
}

/** The lists whose planned location may be a scene name in the session; the scene wins. */
const SCENE_OR_PLACE = new Set<string>(["npcs", "items", "equipment"]);

/**
 * One session's data after the migration: its visits of a group point at the
 * group's place and carry its text (a differing description kept in
 * ownDescription), and its place links by name get the place's id. Returns
 * only the keys that change, and counts the links in `counts`.
 */
export function placedSessionData(
  data: Raw,
  sessionId: number,
  groups: { visits: PlaceVisit[]; text: PlaceText; id: number }[],
  ids: ReadonlyMap<string, number>,
  counts: LinkCounts,
): Raw {
  const out: Raw = {};
  const visits = Array.isArray(data.places) ? [...data.places] : [];
  let changed = false;
  for (const g of groups) {
    for (const v of g.visits) {
      if (v.sessionId !== sessionId) continue;
      const visit = visits[v.index];
      if (!isObject(visit)) continue;
      const before = str(visit.ownDescription);
      const own = ownText(v.text, g.text) && before.trim() !== v.text.description.trim()
        ? before.trim() ? `${before}\n\n${v.text.description}` : v.text.description
        : before;
      const next = { ...visit, stashId: g.id, name: g.text.name, description: g.text.description, ownDescription: own };
      if (JSON.stringify(next) !== JSON.stringify(visit)) {
        visits[v.index] = next;
        changed = true;
      }
    }
  }
  if (changed) out.places = visits;

  const encounters: unknown[] = Array.isArray(data.encounters) ? data.encounters : [];
  const scenes = new Set(encounters.filter(isObject).map((e) => placeKey(str(e.name))).filter(Boolean));
  for (const link of PLACE_LINKS) {
    const list = data[link.key];
    if (!Array.isArray(list)) continue;
    let listChanged = false;
    const next = list.map((el) => {
      if (!isObject(el) || (link.field === "linkedTo" && el.linkedType !== "place") || heldRef(link, el)) return el;
      const name = str(el[link.field]);
      if (!name.trim()) return el;
      const key = placeKey(name);
      if (SCENE_OR_PLACE.has(link.key) && scenes.has(key)) {
        counts.sceneNames++;
        return el;
      }
      const id = ids.get(key);
      if (id === undefined) {
        counts.unknown++;
        return el;
      }
      counts.linked++;
      listChanged = true;
      return { ...el, [link.ref]: { id, name } };
    });
    if (listChanged) out[link.key] = next;
  }
  return out;
}
