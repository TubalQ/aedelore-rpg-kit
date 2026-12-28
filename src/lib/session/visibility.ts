import {
  VISIBLE_TO_ALL,
  VISIBLE_TO_DM,
  isDmOnly,
  isVisibleTo,
  sharedNames,
  type CharacterRef,
  type SessionNpc,
} from "@/lib/schemas/session";

// Who sees a session entry, as the DM sets it in the web: everyone, the
// DM only, or chosen characters. Chosen characters are stored as the MCP
// stores them: their names in visibleTo and, next to them, the id of each in
// visibleToRefs. Whether a character is chosen is decided by isVisibleTo, the
// same rule as the player view, so a ticked box is a player who sees it.

/** Who sees an entry: visibleTo with the ids behind its names. */
export type Visibility = Pick<SessionNpc, "visibleTo" | "visibleToRefs">;

export const VISIBILITY_MODES = ["all", "dm", "chosen"] as const;
export type VisibilityMode = (typeof VISIBILITY_MODES)[number];

export function visibilityMode(visibleTo: string | string[]): VisibilityMode {
  if (isDmOnly(visibleTo)) return "dm";
  // A player without a character sees only what is shared with everyone.
  return isVisibleTo(visibleTo, [], null) ? "all" : "chosen";
}

/** Whether the player of this character sees the entry by who it is shared with. */
export function seesIt(v: Visibility, character: CharacterRef): boolean {
  return isVisibleTo(v.visibleTo, v.visibleToRefs, character);
}

/** Whether `name` in the entry stands for this character: by its id, or for a name without one, by name. */
function standsFor(v: Visibility, name: string, character: CharacterRef): boolean {
  const refs = v.visibleToRefs.filter((r) => r.name === name);
  return refs.length > 0 ? refs.some((r) => r.id === character.id) : name === character.name;
}

/** The names the entry is shared with that stand for none of these characters (one who left, a name without an id). */
export function namesOutside(v: Visibility, roster: readonly CharacterRef[]): string[] {
  return sharedNames(v.visibleTo).filter((name) => !roster.some((c) => standsFor(v, name, c)));
}

const hidden = (refs: CharacterRef[]): Visibility => ({ visibleTo: VISIBLE_TO_DM, visibleToRefs: refs });

/** A list of names, or hidden from every player when it is empty: an empty list is never stored. */
function chosen(names: string[], refs: CharacterRef[]): Visibility {
  if (names.length === 0) return hidden([]);
  return { visibleTo: names, visibleToRefs: refs.filter((r) => names.includes(r.name)) };
}

// Each change returns the entry itself when it changes nothing, so that the
// picker does not save an unchanged card.

/** The ids of the characters an entry is shared with or was shared with before (kept while it is hidden or shown to everyone). */
function keptRefs(v: Visibility): CharacterRef[] {
  if (visibilityMode(v.visibleTo) !== "chosen") return v.visibleToRefs;
  const names = sharedNames(v.visibleTo);
  return v.visibleToRefs.filter((r) => names.includes(r.name));
}

/**
 * Shown to every player. An entry shared with chosen characters keeps their
 * ids, as a hidden one does, so that choosing characters again gives it back
 * to them; a player sees an entry shared with everyone whatever ids it holds
 * (isVisibleTo).
 */
export function toEveryone(v: Visibility): Visibility {
  return visibilityMode(v.visibleTo) === "all" ? v : { visibleTo: VISIBLE_TO_ALL, visibleToRefs: keptRefs(v) };
}

/**
 * Hidden from every player. An entry shared with chosen characters keeps
 * their ids, so that choosing characters again gives it back to them (the
 * save keeps the ids of a hidden entry, linkSharedEntry).
 */
export function toDmOnly(v: Visibility): Visibility {
  if (visibilityMode(v.visibleTo) === "dm") return v;
  return hidden(keptRefs(v));
}

/**
 * Shared with chosen characters: those it was shared with before it was
 * hidden or shown to everyone, by the names they have now in `roster` (the
 * kept ids keep the names they had), or nobody yet, which hides it from every
 * player until a character is chosen.
 */
export function toChosen(v: Visibility, roster: readonly CharacterRef[] = []): Visibility {
  const mode = visibilityMode(v.visibleTo);
  if (mode === "chosen" || (mode === "dm" && v.visibleToRefs.length === 0)) return v;
  if (mode === "all" && v.visibleToRefs.length === 0) return hidden([]);
  const refs = v.visibleToRefs.map((r) => ({ id: r.id, name: roster.find((c) => c.id === r.id)?.name ?? r.name }));
  return chosen([...new Set(refs.map((r) => r.name))], refs);
}

/** The entry also shown to this character, or no longer shown to it. */
export function withCharacter(v: Visibility, character: CharacterRef, on: boolean): Visibility {
  if (seesIt(v, character) === on) return v;
  const names = visibilityMode(v.visibleTo) === "chosen" ? sharedNames(v.visibleTo) : [];
  const refs = v.visibleToRefs.filter((r) => names.includes(r.name) && r.id !== character.id);
  if (on) {
    const next = names.includes(character.name) ? names : [...names, character.name];
    return chosen(next, [...refs, { id: character.id, name: character.name }]);
  }
  // A name stays while another character it stands for keeps it.
  const current = { visibleTo: names, visibleToRefs: v.visibleToRefs };
  return chosen(names.filter((n) => !standsFor(current, n, character) || refs.some((r) => r.name === n)), refs);
}

/** The entry no longer shown to a name that stands for no character in the campaign. */
export function withoutName(v: Visibility, name: string): Visibility {
  return chosen(sharedNames(v.visibleTo).filter((n) => n !== name), v.visibleToRefs.filter((r) => r.name !== name));
}

/**
 * Who sees the entry besides the DM, for its label: everyone, or these
 * names (none: the DM only). A holder of an item sees it whoever it is shared
 * with (player-view.ts).
 */
export function shownTo(v: Visibility, holders: readonly string[] = []): typeof VISIBLE_TO_ALL | string[] {
  if (visibilityMode(v.visibleTo) === "all") return VISIBLE_TO_ALL;
  return [...new Set([...sharedNames(v.visibleTo), ...holders])];
}
