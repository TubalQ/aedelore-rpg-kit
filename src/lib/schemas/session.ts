import { z } from "zod";
import { DmEquipmentBonusSchema, EQUIPMENT_TYPES, RARITIES } from "@/lib/schemas/character";
import {
  tolerantArray,
  tolerantBool,
  tolerantEnum,
  tolerantInt,
  tolerantNum,
  tolerantStr,
  tolerantStashId,
  tolerantStrNullable,
  tolerantVisibleTo,
  tolerantNameList,
  tolerantCharacterRefs,
  tolerantPlaceRef,
  type CharacterRef,
  type PlaceRef,
} from "@/lib/schemas/tolerant";
import { VISIBLE_TO_ALL, VISIBLE_TO_DM, isReservedCharacterName } from "@/lib/schemas/visibility";

// ---------------------------------------------------------------------------
// Session JSONB sub-schemas (stored in game_sessions.data)
// ---------------------------------------------------------------------------

// visibleTo: "all" = synlig för spelare (när entitetens spelvillkor uppfyllts),
// "dm" = dold för alla spelare, string[] = synlig för namngivna karaktärer.
export { VISIBLE_TO_ALL, VISIBLE_TO_DM };
export type { CharacterRef, PlaceRef };

export function isDmOnly(visibleTo: string | string[]): boolean {
  return visibleTo === VISIBLE_TO_DM;
}

// Who an entry is shared with (visibleTo) or handed to (givenTo) is keyed on
// the character's id. The names stay in the entry
// for display and for code that does not know the ids; next to them,
// visibleToRefs/givenToRefs say which character each name stands for. A name
// with a ref matches only that character, whatever it is called now and
// whoever else takes the name later. A name without one (stored before ids,
// and not matched by the migration because no single character in the
// campaign had it) still matches by name, as before.

/** The character names in a visibleTo value: none for "all" and "dm". */
export function sharedNames(visibleTo: string | string[]): string[] {
  if (Array.isArray(visibleTo)) return visibleTo;
  return visibleTo === VISIBLE_TO_ALL || visibleTo === VISIBLE_TO_DM || !visibleTo ? [] : [visibleTo];
}

/**
 * Whether `viewer` is one of the characters in a name list. An empty or
 * reserved name never matches by name: a character called "dm" would
 * otherwise match entries hidden from players (names are refused on create
 * and rename too; this holds whatever got stored).
 */
function isNamed(names: readonly string[], refs: readonly CharacterRef[], viewer: CharacterRef | null): boolean {
  if (!viewer) return false;
  if (refs.some((r) => r.id === viewer.id && names.includes(r.name))) return true;
  if (!viewer.name || isReservedCharacterName(viewer.name)) return false;
  return names.some((n) => n === viewer.name && !refs.some((r) => r.name === n));
}

/**
 * Whether the player of character `viewer` may see an entry. A player with no
 * character (null) only sees entries shared with everyone.
 */
export function isVisibleTo(
  visibleTo: string | string[],
  refs: readonly CharacterRef[],
  viewer: CharacterRef | null,
): boolean {
  if (visibleTo === VISIBLE_TO_ALL) return true;
  if (Array.isArray(visibleTo) && visibleTo.includes(VISIBLE_TO_ALL)) return true;
  return isNamed(sharedNames(visibleTo), refs, viewer);
}

/** Whether an item/equipment entry was handed to this character (never true for no character). */
export function isGivenTo(givenTo: readonly string[], refs: readonly CharacterRef[], viewer: CharacterRef | null): boolean {
  return isNamed(givenTo, refs, viewer);
}

// A session row's status (game_sessions.status, held to these by a CHECK in the
// database). A locked session is read-only until its DM unlocks it.
export const SESSION_STATUSES = ["active", "locked"] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

// Where a session is in its life, as the DM and the players see it: planned
// while the DM prepares it, started once it is played, locked when it is done. Players see started and locked sessions, never a
// planned one. It is read from two columns: status says whether it is locked
// and game_sessions.started whether it has been started, so the lock keeps
// working as before.
export const SESSION_STATES = ["planned", "started", "locked"] as const;
export type SessionState = (typeof SESSION_STATES)[number];

/** A session's state from its row: locked wins, then started, else planned. */
export function sessionState(row: { status: SessionStatus; started: boolean }): SessionState {
  if (row.status === "locked") return "locked";
  return row.started ? "started" : "planned";
}

/** Whether players see the session at all (and its hook and prolog with it). */
export function playersSeeSession(state: SessionState): boolean {
  return state !== "planned";
}

/** The kinds of prep content the session editor adds, links and removes. */
export const CONTENT_KINDS = ["place", "encounter", "npc", "item", "equipment", "readAloud"] as const;
export type ContentKind = (typeof CONTENT_KINDS)[number];

export const NPC_STATUSES = ["unused", "used"] as const;
export const ENCOUNTER_STATUSES = ["planned", "started", "completed"] as const;
// An enemy out of the fight without dying. Defeated stays HP 0.
export const ENEMY_STATUSES = ["fighting", "fled", "surrendered", "captured"] as const;
export const DM_NOTE_CATEGORIES = ["plot", "mechanic", "npc", "plan", "reminder"] as const;
export const DEFAULT_DM_NOTE_CATEGORY = "plan" satisfies DmNoteCategory;

export type NpcStatus = (typeof NPC_STATUSES)[number];
export type EncounterStatus = (typeof ENCOUNTER_STATUSES)[number];
export type EnemyStatus = (typeof ENEMY_STATUSES)[number];
export type DmNoteCategory = (typeof DM_NOTE_CATEGORIES)[number];

// game_sessions.data is parsed on every read and one session is part of the
// campaign's session list, so every field is tolerant (see ./tolerant.ts): a
// bad stored value degrades to its default instead of 500ing the read path.
// A write is checked against their strict form and stored in their shape
// (sanitizeDataPatch in the PUT route): a value the read would turn into a
// default is refused.

// An NPC is a placement of a campaign stash entry: `stashId` points at
// it, and name, role and description are read from it, so every session that
// places the NPC shows the same text. The rest (disposition, where and when,
// met or not, notes, who sees it) is about this placement. The same entry may
// be placed several times in one session.
export const SessionNpcSchema = z.object({
  stashId: tolerantStashId,
  name: tolerantStr(),
  role: tolerantStr(),
  description: tolerantStr(),
  plannedLocation: tolerantStr(),
  plannedLocationRef: tolerantPlaceRef,
  actualLocation: tolerantStr(),
  disposition: tolerantStr(),
  status: tolerantEnum(NPC_STATUSES, "unused"),
  day: tolerantStrNullable,
  time: tolerantStrNullable,
  notes: tolerantStr(),
  visibleTo: tolerantVisibleTo(VISIBLE_TO_ALL),
  visibleToRefs: tolerantCharacterRefs,
});

export type SessionNpc = z.infer<typeof SessionNpcSchema>;

// A place is a visit to a campaign stash place: `stashId` points at it, and
// its name and description are read from it, so every session shows the same
// place. Day, time, visited, notes and who sees it are about this visit, and
// one session may visit a place several times. `ownDescription` is the text
// this session had for the place when it differed from the stash's (the data
// migration keeps it here, so no text is lost).
// Links to a place (an encounter's location, a planned location, a read-aloud
// linked to a place) carry a PlaceRef next to the name: see
// lib/session/place-refs.ts.
export const SessionPlaceSchema = z.object({
  stashId: tolerantStashId,
  name: tolerantStr(),
  description: tolerantStr(),
  ownDescription: tolerantStr(),
  visited: tolerantBool(),
  day: tolerantStrNullable,
  time: tolerantStrNullable,
  notes: tolerantStr(),
  visibleTo: tolerantVisibleTo(VISIBLE_TO_ALL),
  visibleToRefs: tolerantCharacterRefs,
});

export type SessionPlace = z.infer<typeof SessionPlaceSchema>;

// role/armor/weapon/atkBonus/dmg/disposition are written by the MCP prep tools
// and shown on the encounter card; they were previously stripped on read and
// lost on the next save from the web.
//
// An enemy made from a template is a copy: the template never changes
// it. It remembers where it came from, so a planned encounter can offer to
// update it when the template changes: `templateId` is the campaign's enemy
// template in the stash, `creature` the bestiary creature's slug,
// `creatureRev` the revision of that creature's stat row the copy was made
// from, and `templateAt` when the source was copied (its updatedAt then). All
// are optional; an enemy without them is the DM's own.
export const EncounterEnemySchema = z.object({
  name: tolerantStr(),
  hp: tolerantInt,
  maxHp: tolerantInt,
  role: tolerantStr(),
  disposition: tolerantStr(),
  armor: tolerantStr(),
  weapon: tolerantStr(),
  atkBonus: tolerantStr(),
  dmg: tolerantStr(),
  notes: tolerantStr(),
  status: tolerantEnum(ENEMY_STATUSES, "fighting"),
  templateId: tolerantStashId.optional(),
  creature: tolerantStrNullable.optional(),
  creatureRev: tolerantStrNullable.optional(),
  templateAt: tolerantStrNullable.optional(),
});

export type EncounterEnemy = z.infer<typeof EncounterEnemySchema>;

const SessionEncounterSchema = z.object({
  name: tolerantStr(),
  location: tolerantStr(),
  locationRef: tolerantPlaceRef,
  enemies: tolerantArray(EncounterEnemySchema),
  tactics: tolerantStr(),
  loot: tolerantStr(),
  // A missing status is a new (planned) encounter. An unknown stored value
  // (e.g. "defeated" from an older MCP writer) reads as completed.
  status: z.union([z.undefined().transform(() => "planned" as const), tolerantEnum(ENCOUNTER_STATUSES, "completed")]),
  day: tolerantStrNullable,
  time: tolerantStrNullable,
  notes: tolerantStr(),
  visibleTo: tolerantVisibleTo(VISIBLE_TO_ALL),
  visibleToRefs: tolerantCharacterRefs,
});

export type SessionEncounter = z.infer<typeof SessionEncounterSchema>;

// Items and equipment are placements of campaign stash entries: `stashId`
// points at the entry, whose content (name, description, stats) is read from
// the stash. The rest of the fields are about this placement.
export const SessionItemSchema = z.object({
  stashId: tolerantStashId,
  name: tolerantStr(),
  description: tolerantStr(),
  plannedLocation: tolerantStr(),
  plannedLocationRef: tolerantPlaceRef,
  actualLocation: tolerantStr(),
  found: tolerantBool(),
  // The characters holding it. One name when handed over, several when shared.
  givenTo: tolerantNameList,
  givenToRefs: tolerantCharacterRefs,
  day: tolerantStrNullable,
  time: tolerantStrNullable,
  notes: tolerantStr(),
  visibleTo: tolerantVisibleTo(VISIBLE_TO_ALL),
  visibleToRefs: tolerantCharacterRefs,
});

export type SessionItem = z.infer<typeof SessionItemSchema>;

export const SessionEquipmentSchema = z.object({
  stashId: tolerantStashId,
  name: tolerantStr(),
  type: tolerantEnum(EQUIPMENT_TYPES, "misc"),
  baseWeapon: tolerantStr(),
  atkBonus: tolerantStr(),
  // For a weapon: the attribute whose modifier is added to ATK ("" adds none; see DmEquipmentSchema).
  ability: tolerantStr(),
  damage: tolerantStr(),
  range: tolerantStr(),
  breakVal: tolerantStr(),
  advantage: tolerantStr(),
  baseArmor: tolerantStr(),
  bodypart: tolerantStr(),
  hp: tolerantNum,
  maxHp: tolerantNum,
  ac: tolerantNum,
  disadvantage: tolerantStr(),
  description: tolerantStr(),
  bonuses: tolerantArray(DmEquipmentBonusSchema),
  specialEffect: tolerantStr(),
  rarity: tolerantEnum(RARITIES, "common"),
  // For misc equipment: the sort it is worn as (see domain/wear-slots.ts).
  wearSlot: tolerantStr(),
  // The characters holding it (see SessionItemSchema).
  givenTo: tolerantNameList,
  givenToRefs: tolerantCharacterRefs,
  plannedLocation: tolerantStr(),
  plannedLocationRef: tolerantPlaceRef,
  day: tolerantStrNullable,
  time: tolerantStrNullable,
  notes: tolerantStr(),
  // Loot the DM places is DM-only until explicitly revealed or given to a
  // character - matches how items stay hidden until `found`.
  visibleTo: tolerantVisibleTo(VISIBLE_TO_DM),
  visibleToRefs: tolerantCharacterRefs,
});

export type SessionEquipment = z.infer<typeof SessionEquipmentSchema>;

const SessionReadAloudSchema = z.object({
  title: tolerantStr(),
  text: tolerantStr(),
  read: tolerantBool(),
  day: tolerantStrNullable,
  time: tolerantStrNullable,
  linkedType: tolerantStrNullable,
  linkedTo: tolerantStr(),
  // Only for a link to a place (linkedType "place").
  linkedRef: tolerantPlaceRef,
  visibleTo: tolerantVisibleTo(VISIBLE_TO_ALL),
  visibleToRefs: tolerantCharacterRefs,
});

export type SessionReadAloud = z.infer<typeof SessionReadAloudSchema>;

const SessionEventSchema = z.object({
  text: tolerantStr(),
  timestamp: tolerantStr(),
  day: tolerantStrNullable,
  time: tolerantStrNullable,
  linkedType: tolerantStrNullable,
  linkedTo: tolerantStr(),
  linkedRef: tolerantPlaceRef,
  visibleTo: tolerantVisibleTo(VISIBLE_TO_ALL),
  visibleToRefs: tolerantCharacterRefs,
});

export type SessionEvent = z.infer<typeof SessionEventSchema>;

const SessionTurningPointSchema = z.object({
  description: tolerantStr(),
  consequence: tolerantStr(),
  linkedType: tolerantStrNullable,
  linkedTo: tolerantStr(),
  linkedRef: tolerantPlaceRef,
  day: tolerantStrNullable,
  time: tolerantStrNullable,
  visibleTo: tolerantVisibleTo(VISIBLE_TO_ALL),
  visibleToRefs: tolerantCharacterRefs,
});

export type SessionTurningPoint = z.infer<typeof SessionTurningPointSchema>;

const SessionDmNoteSchema = z.object({
  timestamp: tolerantStr(),
  text: tolerantStr(),
  category: tolerantEnum(DM_NOTE_CATEGORIES, DEFAULT_DM_NOTE_CATEGORY),
});

export type SessionDmNote = z.infer<typeof SessionDmNoteSchema>;

const EMPTY_SESSION_NOTES = { summary: "", wentWell: "", improve: "", followUp: "" };

const SessionNotesSchema = z
  .object({
    summary: tolerantStr(),
    wentWell: tolerantStr(),
    improve: tolerantStr(),
    followUp: tolerantStr(),
  })
  .catch(EMPTY_SESSION_NOTES);

export type SessionNotes = z.infer<typeof SessionNotesSchema>;

// ---------------------------------------------------------------------------
// Session data (the full JSONB structure)
// ---------------------------------------------------------------------------

export const SessionDataSchema = z.object({
  hook: tolerantStr(),
  prolog: tolerantStr(),
  npcs: tolerantArray(SessionNpcSchema),
  places: tolerantArray(SessionPlaceSchema),
  encounters: tolerantArray(SessionEncounterSchema),
  items: tolerantArray(SessionItemSchema),
  equipment: tolerantArray(SessionEquipmentSchema),
  readAloud: tolerantArray(SessionReadAloudSchema),
  eventLog: tolerantArray(SessionEventSchema),
  turningPoints: tolerantArray(SessionTurningPointSchema),
  dmNotes: tolerantArray(SessionDmNoteSchema),
  sessionNotes: SessionNotesSchema,
});

export type SessionData = z.infer<typeof SessionDataSchema>;

// ---------------------------------------------------------------------------
// API request schemas
// ---------------------------------------------------------------------------

export const CreateSessionSchema = z.object({
  campaignId: z.number().int().positive(),
  title: z.string().max(200).optional().default(""),
  date: z.string().max(50).optional().default(""),
  location: z.string().max(200).optional().default(""),
  gameLocation: z.string().max(200).optional().default(""),
});

export type CreateSessionInput = z.infer<typeof CreateSessionSchema>;

export const UpdateSessionSchema = z.object({
  title: z.string().max(200).optional(),
  date: z.string().max(50).optional(),
  location: z.string().max(200).optional(),
  gameLocation: z.string().max(200).optional(),
  data: z.record(z.string(), z.unknown()).optional(),
  // Each changed data key as the writer saw it before changing it: the save is
  // merged against the stored value instead of replacing it (lib/session/merge.ts).
  base: z.record(z.string(), z.unknown()).optional(),
  // Data keys a failed save already tried to write (its answer may have been lost).
  tried: z.record(z.string(), z.unknown()).optional(),
});

export type UpdateSessionInput = z.infer<typeof UpdateSessionSchema>;

// ---------------------------------------------------------------------------
// Response types
// ---------------------------------------------------------------------------

export type SessionRow = {
  id: number;
  campaignId: number;
  userId: string;
  sessionNumber: number;
  title: string | null;
  date: string | null;
  location: string | null;
  gameLocation: string | null;
  status: SessionStatus;
  /** Whether the DM has started it; see sessionState. */
  started: boolean;
  data: SessionData;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
};

/** A scene as a list of sessions shows it: the stash's session picker places an entry at one. */
export const SessionEncounterSummarySchema = SessionEncounterSchema.pick({
  name: true,
  location: true,
  locationRef: true,
  day: true,
  time: true,
});

export type SessionEncounterSummary = z.infer<typeof SessionEncounterSummarySchema>;

/**
 * A session as a campaign's session list shows it (the DM's list, the stash's
 * session picker): its columns and its scenes, without the rest of its data.
 * The session editor reads the whole session (SessionRow).
 */
export type SessionSummary = Pick<
  SessionRow,
  "id" | "campaignId" | "sessionNumber" | "title" | "date" | "status" | "started" | "createdAt" | "updatedAt"
> & { encounters: SessionEncounterSummary[] };

/** How many sessions `?ids=` may name in one request. */
export const SESSION_LIST_MAX_IDS = 50;

/**
 * `GET /api/campaigns/:id/sessions`: whole rows (what the MCP reads), or
 * `?view=summary`. `?ids=3,7` keeps only those sessions of the campaign (in
 * either view), so the MCP reads in full only the few sessions it shows.
 */
export const SessionListQuerySchema = z.object({
  view: z.enum(["full", "summary"]).default("full"),
  ids: z
    .string()
    .regex(/^\d{1,10}(,\d{1,10})*$/, "a comma-separated list of session ids")
    .transform((s) => [...new Set(s.split(",").map(Number))])
    .pipe(z.array(z.number().int().positive().max(2_147_483_647)).max(SESSION_LIST_MAX_IDS))
    .optional(),
});

// ---------------------------------------------------------------------------
// Factories for new entries. The schema is the single source of defaults, so
// UI code never hand-writes a full empty object that can drift from it.
// What the DM creates in the web starts hidden from the players:
// they see it once the DM shares it. The read schemas keep "all" as the
// default of an entry stored without visibleTo, which is what the MCP writes.
// ---------------------------------------------------------------------------

/** Who sees an entry the DM creates in the web, until the DM changes it. */
export const NEW_ENTRY_VISIBILITY = VISIBLE_TO_DM;
const hiddenAtFirst = { visibleTo: NEW_ENTRY_VISIBILITY };

export const newNpc = (init: Partial<SessionNpc> = {}): SessionNpc => SessionNpcSchema.parse({ ...hiddenAtFirst, ...init });
export const newPlace = (init: Partial<SessionPlace> = {}): SessionPlace =>
  SessionPlaceSchema.parse({ ...hiddenAtFirst, ...init });
export const newEncounter = (init: Partial<SessionEncounter> = {}): SessionEncounter =>
  SessionEncounterSchema.parse({ ...hiddenAtFirst, ...init });
export const newEnemy = (init: Partial<EncounterEnemy> = {}): EncounterEnemy =>
  EncounterEnemySchema.parse(init);
export const newItem = (init: Partial<SessionItem> = {}): SessionItem => SessionItemSchema.parse({ ...hiddenAtFirst, ...init });
// A new card starts as a weapon, the DM's usual case (pick a base weapon right
// away). The read schema keeps "misc" for stored cards without a type.
export const newSessionEquipment = (init: Partial<SessionEquipment> = {}): SessionEquipment =>
  SessionEquipmentSchema.parse({ type: "weapon", ...hiddenAtFirst, ...init });
export const newReadAloud = (init: Partial<SessionReadAloud> = {}): SessionReadAloud =>
  SessionReadAloudSchema.parse({ ...hiddenAtFirst, ...init });
