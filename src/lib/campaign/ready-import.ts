import { STASH_SESSION_KEYS } from "@/lib/schemas/stash";
import { VISIBLE_TO_ALL, VISIBLE_TO_DM } from "@/lib/schemas/visibility";
import { sharedNames, type EncounterStatus, type EnemyStatus, type NpcStatus } from "@/lib/schemas/session";
import { PLACE_LINKS } from "@/lib/session/place-refs";

// An import of a ready campaign copies its sessions' stored data into
// the user's new campaign. These work on the stored JSON as it is (unparsed),
// so keys the schema does not know come along unchanged.
//
// - remapSessionData: every reference to a stash entry of the ready campaign
//   points at its copy in the new campaign. An id with no copy becomes null,
//   which reads as a dangling id does today.
// - clearCharacterRefs: a ready campaign has no characters, so nothing in the
//   copy is shared with or handed to one; an entry shared with named
//   characters is for the DM alone.
// - toPlannedSession: a ready campaign may have been played before it moved
//   to the catalog, so its sessions keep only their planning, as a session
//   not yet played has it: no event log or session notes, and nothing marked
//   met, visited, found, read, fought or completed.

type Raw = Record<string, unknown>;

const isObject = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v);

/** The stash ids of the ready campaign mapped to those of its copies. */
export type StashIdMap = ReadonlyMap<number, number>;

function remapId(value: unknown, idMap: StashIdMap): number | null {
  return typeof value === "number" ? (idMap.get(value) ?? null) : null;
}

/** A list element with `key` remapped, when the element has it. */
function withRemapped(el: Raw, key: string, idMap: StashIdMap): Raw {
  return key in el && el[key] !== null ? { ...el, [key]: remapId(el[key], idMap) } : el;
}

function mapList(value: unknown, fn: (el: Raw) => Raw): unknown {
  return Array.isArray(value) ? value.map((el) => (isObject(el) ? fn(el) : el)) : value;
}

/** A place ref with its id remapped; null when the place has no copy. */
function remapPlaceRef(ref: unknown, idMap: StashIdMap): unknown {
  if (!isObject(ref)) return ref;
  const id = remapId(ref.id, idMap);
  return id === null ? null : { ...ref, id };
}

/** The session data with every stash reference pointing at the copies in `idMap`. */
export function remapSessionData(raw: Raw, idMap: StashIdMap): Raw {
  const out: Raw = { ...raw };
  // Placements of stash entries: one list per kind that is placed.
  for (const key of STASH_SESSION_KEYS) out[key] = mapList(out[key], (el) => withRemapped(el, "stashId", idMap));
  // Enemies copied from an enemy template remember it.
  out.encounters = mapList(out.encounters, (enc) =>
    "enemies" in enc ? { ...enc, enemies: mapList(enc.enemies, (enemy) => withRemapped(enemy, "templateId", idMap)) } : enc,
  );
  // Links to a place carry its id (a read-aloud and the like only when it links to a place).
  for (const link of PLACE_LINKS) {
    out[link.key] = mapList(out[link.key], (el) => {
      if (!(link.ref in el) || el[link.ref] === null) return el;
      if (link.field === "linkedTo" && el.linkedType !== "place") return el;
      return { ...el, [link.ref]: remapPlaceRef(el[link.ref], idMap) };
    });
  }
  return out;
}

/** Who sees an entry once no character is left: named characters become the DM alone. */
function visibilityWithoutCharacters(visibleTo: unknown): unknown {
  if (Array.isArray(visibleTo) && visibleTo.includes(VISIBLE_TO_ALL)) return VISIBLE_TO_ALL;
  if (typeof visibleTo === "string") return sharedNames(visibleTo).length > 0 ? VISIBLE_TO_DM : visibleTo;
  if (Array.isArray(visibleTo)) return visibleTo.length > 0 ? VISIBLE_TO_DM : visibleTo;
  return visibleTo;
}

function withoutCharacters(el: Raw): Raw {
  const out: Raw = { ...el };
  delete out.visibleToRefs;
  delete out.givenToRefs;
  if ("givenTo" in out) out.givenTo = [];
  if ("visibleTo" in out) out.visibleTo = visibilityWithoutCharacters(out.visibleTo);
  return out;
}

/** The session data with nothing shared with or handed to a character. */
export function clearCharacterRefs(raw: Raw): Raw {
  const out: Raw = { ...raw };
  for (const [key, value] of Object.entries(raw)) {
    if (Array.isArray(value)) out[key] = mapList(value, withoutCharacters);
  }
  return out;
}

// A session's play state as a session not yet played has it (the defaults of
// the session schema's play fields).
const UNPLAYED_NPC: NpcStatus = "unused";
const UNPLAYED_ENCOUNTER: EncounterStatus = "planned";
const UNPLAYED_ENEMY: EnemyStatus = "fighting";
const NO_SESSION_NOTES = { summary: "", wentWell: "", improve: "", followUp: "" };

/** An enemy as before the fight: fighting, at full HP when it has a max. */
function unfoughtEnemy(enemy: Raw): Raw {
  const out: Raw = { ...enemy, status: UNPLAYED_ENEMY };
  if (typeof enemy.maxHp === "number" && enemy.maxHp > 0) out.hp = enemy.maxHp;
  return out;
}

/**
 * The session data with only its planning: what happened when it was played
 * (the event log, the session notes) is dropped, and every entry is as before
 * the session was played. Other keys come along unchanged.
 */
export function toPlannedSession(raw: Raw): Raw {
  const out: Raw = { ...raw };
  if ("eventLog" in out) out.eventLog = [];
  if ("sessionNotes" in out) out.sessionNotes = { ...NO_SESSION_NOTES };
  out.npcs = mapList(out.npcs, (el) => ({ ...el, status: UNPLAYED_NPC, actualLocation: "" }));
  out.places = mapList(out.places, (el) => ({ ...el, visited: false }));
  out.items = mapList(out.items, (el) => ({ ...el, found: false, actualLocation: "" }));
  out.readAloud = mapList(out.readAloud, (el) => ({ ...el, read: false }));
  out.encounters = mapList(out.encounters, (enc) => ({
    ...enc,
    status: UNPLAYED_ENCOUNTER,
    ...("enemies" in enc ? { enemies: mapList(enc.enemies, unfoughtEnemy) } : {}),
  }));
  return out;
}
