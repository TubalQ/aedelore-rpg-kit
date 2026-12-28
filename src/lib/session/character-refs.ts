import { SessionDataSchema, VISIBLE_TO_ALL, isDmOnly, sharedNames, type CharacterRef, type SessionData } from "@/lib/schemas/session";
import { isReservedCharacterName } from "@/lib/schemas/visibility";

// The character ids behind the names in visibleTo and givenTo (see
// isVisibleTo in schemas/session.ts). Two directions:
//
// - Writing: every name the save carries gets the id of the character it
//   stands for. A name that already has one keeps it (the DM's editor and the
//   MCP send back what they read). A name without one, such as a name the MCP
//   was given, is the live character in the campaign with exactly that name
//   (live names are unique in a campaign). No such character: it stays a name.
// - Reading: a name with an id is shown as the character's current name, so a
//   DM's rename shows everywhere without anything being moved.

type SharedEntry = { visibleTo: string | string[]; visibleToRefs: CharacterRef[] };
type GivenEntry = { givenTo: string[]; givenToRefs: CharacterRef[] };

/** The live characters of a campaign (for names without an id) and every character's current name. */
export interface CampaignRoster {
  live: readonly CharacterRef[];
  names: ReadonlyMap<number, string>;
}

export const EMPTY_ROSTER: CampaignRoster = { live: [], names: new Map() };

/** The refs for a name list: kept where they still stand for a name in it, looked up in `live` for a name without one. */
export function linkRefs(names: readonly string[], refs: readonly CharacterRef[], live: readonly CharacterRef[]): CharacterRef[] {
  const out: CharacterRef[] = [];
  const add = (ref: CharacterRef): void => {
    if (!out.some((r) => r.id === ref.id)) out.push(ref);
  };
  for (const ref of refs) if (names.includes(ref.name)) add(ref);
  for (const name of names) {
    if (out.some((r) => r.name === name) || !name || isReservedCharacterName(name)) continue;
    const matches = live.filter((c) => c.name === name);
    if (matches.length === 1) add({ id: matches[0].id, name });
  }
  return out;
}

/** A name list with each name that has an id shown as that character's current name. */
export function currentNames(
  names: readonly string[],
  refs: readonly CharacterRef[],
  current: ReadonlyMap<number, string>,
): { names: string[]; refs: CharacterRef[]; changed: boolean } {
  let changed = false;
  const nextRefs = refs.map((r) => {
    const now = current.get(r.id);
    if (now === undefined || now === r.name || !names.includes(r.name)) return r;
    changed = true;
    return { id: r.id, name: now };
  });
  if (!changed) return { names: [...names], refs: [...refs], changed };
  const nextNames: string[] = [];
  for (const name of names) {
    const ids = refs.map((r, i) => (r.name === name ? nextRefs[i].name : null)).filter((n): n is string => n !== null);
    for (const n of ids.length > 0 ? ids : [name]) if (!nextNames.includes(n)) nextNames.push(n);
  }
  return { names: nextNames, refs: nextRefs, changed };
}

/**
 * The entry with the ids of the names it is shared with. One hidden from the
 * players ("dm") or shown to all of them keeps its refs as they are: they are
 * the characters it was shared with before, so that choosing characters again
 * gives it back to them (toChosen in visibility.ts). The refs change nothing
 * about who sees it (isVisibleTo).
 */
export function linkSharedEntry<T extends SharedEntry>(entry: T, live: readonly CharacterRef[]): T {
  if (isDmOnly(entry.visibleTo) || entry.visibleTo === VISIBLE_TO_ALL) return entry;
  return { ...entry, visibleToRefs: linkRefs(sharedNames(entry.visibleTo), entry.visibleToRefs, live) };
}

export function linkGivenEntry<T extends GivenEntry>(entry: T, live: readonly CharacterRef[]): T {
  return { ...entry, givenToRefs: linkRefs(entry.givenTo, entry.givenToRefs, live) };
}

export function sharedWithCurrentNames<T extends SharedEntry>(entry: T, current: ReadonlyMap<number, string>): T {
  const names = sharedNames(entry.visibleTo);
  const next = currentNames(names, entry.visibleToRefs, current);
  return next.changed ? { ...entry, visibleTo: next.names, visibleToRefs: next.refs } : entry;
}

export function givenWithCurrentNames<T extends GivenEntry>(entry: T, current: ReadonlyMap<number, string>): T {
  const next = currentNames(entry.givenTo, entry.givenToRefs, current);
  return next.changed ? { ...entry, givenTo: next.names, givenToRefs: next.refs } : entry;
}

type Lists = Partial<SessionData>;

/** Applies `shared` to every entry with a visibleTo, then `given` to every item and equipment. */
function mapEntries(
  data: Lists,
  shared: <T extends SharedEntry>(entry: T) => T,
  given: <T extends GivenEntry>(entry: T) => T,
): Lists {
  const out: Lists = {};
  if (data.npcs) out.npcs = data.npcs.map((e) => shared(e));
  if (data.places) out.places = data.places.map((e) => shared(e));
  if (data.encounters) out.encounters = data.encounters.map((e) => shared(e));
  if (data.items) out.items = data.items.map((e) => given(shared(e)));
  if (data.equipment) out.equipment = data.equipment.map((e) => given(shared(e)));
  if (data.readAloud) out.readAloud = data.readAloud.map((e) => shared(e));
  if (data.eventLog) out.eventLog = data.eventLog.map((e) => shared(e));
  if (data.turningPoints) out.turningPoints = data.turningPoints.map((e) => shared(e));
  return out;
}

/** Session data as the DM and the players are shown it: names with an id are current. */
export function withCurrentNames(data: SessionData, roster: CampaignRoster): SessionData {
  if (roster.names.size === 0) return data;
  return {
    ...data,
    ...mapEntries(
      data,
      (e) => sharedWithCurrentNames(e, roster.names),
      (e) => givenWithCurrentNames(e, roster.names),
    ),
  };
}

const LIST_KEYS = ["npcs", "places", "encounters", "items", "equipment", "readAloud", "eventLog", "turningPoints"] as const;

/**
 * A (sanitised) session data patch with every visibleTo and givenTo name
 * linked to its character's id where there is one (see the top of this file).
 */
export function linkSessionCharacters(patch: Record<string, unknown>, roster: CampaignRoster): Record<string, unknown> {
  const lists: Lists = {};
  let any = false;
  for (const key of LIST_KEYS) {
    if (!(key in patch)) continue;
    any = true;
    Object.assign(lists, { [key]: SessionDataSchema.shape[key].parse(patch[key]) });
  }
  if (!any) return patch;
  return {
    ...patch,
    ...mapEntries(
      lists,
      (e) => linkSharedEntry(e, roster.live),
      (e) => linkGivenEntry(e, roster.live),
    ),
  };
}
