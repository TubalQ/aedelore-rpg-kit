import {
  SessionDataSchema,
  isGivenTo,
  isVisibleTo,
  playersSeeSession,
  type CharacterRef,
  type SessionState,
  type SessionData,
  type SessionEquipment,
  type SessionItem,
} from "@/lib/schemas/session";
import { refHolds } from "@/lib/session/place-refs";

// What a player sees of one session: only what was revealed to everyone or to
// their character, without the DM's private fields. This is the one place
// players' access to session content is decided (the player-view route is
// their only way to session data). The player is their character: its id
// decides, its name only for entries stored before ids.

/** An item as a player is shown it; givenToMe says whether it was handed to their character. */
export type PlayerSessionItem = Pick<SessionItem, "name" | "description" | "found" | "givenTo"> & { givenToMe: boolean };

/** Equipment as a player is shown it; givenToMe as for items. */
export type PlayerSessionEquipment = Pick<SessionEquipment, "name" | "type" | "rarity" | "description" | "specialEffect" | "givenTo"> & {
  givenToMe: boolean;
};

/**
 * The entries of one session a player is shown, whole: only what was revealed
 * to everyone or to their character. An item or piece of equipment carries
 * whether it was handed to their character (mine).
 */
function shownEntries(d: SessionData, viewer: CharacterRef | null) {
  return {
    npcs: d.npcs.filter((n) => n.status === "used" && isVisibleTo(n.visibleTo, n.visibleToRefs, viewer)),
    places: d.places.filter((p) => p.visited && isVisibleTo(p.visibleTo, p.visibleToRefs, viewer)),
    // Encounters: only ones that have actually started/finished and are visible.
    encounters: d.encounters.filter((e) => e.status !== "planned" && isVisibleTo(e.visibleTo, e.visibleToRefs, viewer)),
    // An item explicitly handed to this character is visible to them;
    // otherwise it must have been found in the world AND be visible.
    // The holders of a card with a stash entry are who holds the entry now
    // (withPlayerHolders), which may have come from Manage or another session,
    // so that card stays hidden until it is found here, also from them.
    items: d.items
      .map((it) => ({ it, mine: isGivenTo(it.givenTo, it.givenToRefs, viewer) }))
      .filter(({ it, mine }) => (mine && (it.found || it.stashId === null)) || (it.found && isVisibleTo(it.visibleTo, it.visibleToRefs, viewer))),
    equipment: d.equipment
      .map((eq) => ({ eq, mine: isGivenTo(eq.givenTo, eq.givenToRefs, viewer) }))
      .filter(({ eq, mine }) => mine || isVisibleTo(eq.visibleTo, eq.visibleToRefs, viewer)),
    readAloud: d.readAloud.filter((r) => r.read && isVisibleTo(r.visibleTo, r.visibleToRefs, viewer)),
    eventLog: d.eventLog.filter((e) => isVisibleTo(e.visibleTo, e.visibleToRefs, viewer)),
    turningPoints: d.turningPoints.filter((tp) => isVisibleTo(tp.visibleTo, tp.visibleToRefs, viewer)),
  };
}

type Shown = ReturnType<typeof shownEntries>;

// Holders stay: Party finds says who in the party has it. givenToMe says
// whether one of them is this character (the page lists what it received).
const playerItem = ({ it, mine }: Shown["items"][number]): PlayerSessionItem => ({
  name: it.name, description: it.description, found: it.found, givenTo: it.givenTo, givenToMe: mine,
});
const playerEquipment = ({ eq, mine }: Shown["equipment"][number]): PlayerSessionEquipment => ({
  name: eq.name, type: eq.type, rarity: eq.rarity, description: eq.description, specialEffect: eq.specialEffect, givenTo: eq.givenTo, givenToMe: mine,
});

/**
 * The session as the player is shown it. A planned session shows nothing:
 * the player reads never return one, and this holds whatever reaches it.
 * Hook and prolog are shown once the session is started.
 */
export function filterSessionForPlayer(
  data: Record<string, unknown>,
  viewer: CharacterRef | null,
  state: SessionState,
): Record<string, unknown> {
  if (!playersSeeSession(state)) return {};
  const parsed = SessionDataSchema.safeParse(data);
  if (!parsed.success) return {};
  const d = parsed.data;
  const shown = shownEntries(d, viewer);

  // Only the fields a player is shown. Everything else stays with the
  // DM: visibleTo (who else was shown it), plannedLocation and linkedTo (can
  // name places and people not revealed yet), stashId, day/time, notes, and
  // the character ids.
  return {
    hook: d.hook,
    prolog: d.prolog,
    npcs: shown.npcs.map((n) => ({ name: n.name, role: n.role, description: n.description, disposition: n.disposition })),
    // ownDescription: what this session said about the place when it differed from the stash.
    places: shown.places.map((p) => ({ name: p.name, description: p.description, ownDescription: p.ownDescription })),
    encounters: shown.encounters.map((e) => ({ name: e.name, location: e.location, status: e.status })),
    items: shown.items.map(playerItem),
    equipment: shown.equipment.map(playerEquipment),
    readAloud: shown.readAloud.map((r) => ({ title: r.title, text: r.text })),
    eventLog: shown.eventLog.map((e) => ({ text: e.text, timestamp: e.timestamp })),
    turningPoints: shown.turningPoints.map((tp) => ({ description: tp.description, consequence: tp.consequence })),
    // `summary` is the DM's "what happened this session" recap - players get it
    // as their story-so-far. `wentWell`/`improve` stay DM-private (GM retro).
    sessionNotes: { summary: d.sessionNotes.summary, followUp: d.sessionNotes.followUp },
  };
}

/**
 * The stash entries whose content a player is shown in one session: the
 * entries its shown NPCs, places, items and equipment place, and the places
 * its shown scenes are at (a scene shows its place's current name). The
 * player view reads only these from the stash; the rest of an entry's text
 * never reaches the player.
 */
export function shownStashIds(d: SessionData, viewer: CharacterRef | null): number[] {
  const shown = shownEntries(d, viewer);
  const ids = [
    ...shown.npcs.map((n) => n.stashId),
    ...shown.places.map((p) => p.stashId),
    ...shown.items.map(({ it }) => it.stashId),
    ...shown.equipment.map(({ eq }) => eq.stashId),
    ...shown.encounters.map((e) => (refHolds(e.location, e.locationRef) ? e.locationRef.id : null)),
  ];
  return ids.filter((id): id is number => id !== null);
}

// ---------------------------------------------------------------------------
// The player's session list. A locked session is listed without its
// content, which the player's page reads when the card is opened: only which
// parts the card has and what was handed to their character, from the same
// entries filterSessionForPlayer shows.
// ---------------------------------------------------------------------------

/** The parts of a session's data its entry in the player's list is made from: the rest is not read. */
export const PLAYER_SUMMARY_KEYS = ["npcs", "places", "items", "equipment", "readAloud"] as const satisfies readonly (keyof SessionData)[];

/** Which parts a session's card has for the player, the icons on the closed card. */
export interface PlayerSessionShows {
  readAloud: boolean;
  places: boolean;
  npcs: boolean;
  /** Items or equipment. */
  rewards: boolean;
}

export interface PlayerSessionSummary {
  shows: PlayerSessionShows;
  /** What was handed to the player's character in the session, as filterSessionForPlayer shows it. */
  received: { items: PlayerSessionItem[]; equipment: PlayerSessionEquipment[] };
}

/** A session's entry in the player's list. Reads only PLAYER_SUMMARY_KEYS of `d`. */
export function summarizeSessionForPlayer(d: SessionData, viewer: CharacterRef | null): PlayerSessionSummary {
  const shown = shownEntries(d, viewer);
  return {
    shows: {
      readAloud: shown.readAloud.length > 0,
      places: shown.places.length > 0,
      npcs: shown.npcs.length > 0,
      rewards: shown.items.length > 0 || shown.equipment.length > 0,
    },
    received: {
      items: shown.items.filter((e) => e.mine).map(playerItem),
      equipment: shown.equipment.filter((e) => e.mine).map(playerEquipment),
    },
  };
}

/**
 * The stash entries of the items and equipment a session shows the player
 * (shownStashIds without the rest): its list entry needs their current
 * content, as the whole session does.
 */
export function shownRewardStashIds(d: SessionData, viewer: CharacterRef | null): number[] {
  const shown = shownEntries(d, viewer);
  const ids = [...shown.items.map(({ it }) => it.stashId), ...shown.equipment.map(({ eq }) => eq.stashId)];
  return ids.filter((id): id is number => id !== null);
}
