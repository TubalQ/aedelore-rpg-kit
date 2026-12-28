import { z } from "zod";
import { DmEquipmentInputSchema, DmEquipmentSchema, QuestItemSchema } from "@/lib/schemas/character";
import {
  EncounterEnemySchema,
  NEW_ENTRY_VISIBILITY,
  SessionNpcSchema,
  SessionPlaceSchema,
  type SessionEquipment,
  type SessionItem,
  type SessionPlace,
} from "@/lib/schemas/session";
import { SLUG_RE } from "@/lib/schemas/system-data";
import type { StashShop } from "@/lib/schemas/shop";

// ---------------------------------------------------------------------------
// Campaign stash (förråd). An entry is an item ("quest"), a piece of DM
// equipment, an NPC, an enemy template or a place. An item's or equipment's
// content has the same shape as on a character, without the per-holder
// fields; an NPC's is what every session shares about it: name, role and
// description. How the NPC stands
// towards the party, where and when it shows up and whether it was met stay
// per session.
//
// An enemy template holds the fields of an enemy in
// an encounter except HP and status. It is never placed: the combat tab of a
// scene (and the MCP) copies it into an encounter, as many as asked for, and
// the copies do not follow later edits of the template. They remember it
// (templateId), so a planned encounter can offer to update them.
//
// A place's content is its name, its description and an optional wiki page;
// a session visits it (day, time, visited, who sees it), and links to it
// carry its id.
// ---------------------------------------------------------------------------

export const STASH_KINDS = ["quest", "equipment", "npc", "enemy", "place"] as const;
export type StashKind = (typeof STASH_KINDS)[number];

export const StashQuestSchema = QuestItemSchema.omit({ sessionName: true, stashId: true });
export const StashEquipmentSchema = DmEquipmentSchema.omit({ sessionName: true, stashId: true });
/** Stash equipment as a request writes it (see DmEquipmentInputSchema). */
export const StashEquipmentInputSchema = DmEquipmentInputSchema.omit({ sessionName: true, stashId: true });
/** The NPC fields every session shares; the rest of a card is about the placement. */
export const StashNpcSchema = SessionNpcSchema.pick({ name: true, role: true, description: true }).extend({
  // An entry always has a name; role and description read as on the card.
  name: z.string().trim().min(1),
});
/** A stash NPC as a request writes it: a role or description of another type is a 400, never turned into text. */
export const StashNpcInputSchema = StashNpcSchema.extend({
  role: z.string().default(""),
  description: z.string().default(""),
});
/** An enemy template: an enemy in an encounter without HP, status and where it came from. */
export const StashEnemySchema = EncounterEnemySchema.omit({
  hp: true,
  status: true,
  templateId: true,
  creature: true,
  creatureRev: true,
  templateAt: true,
}).extend({
  name: z.string().trim().min(1),
});
/**
 * An enemy template as a request writes it. The enemy's read fields are
 * tolerant (a number turns into text, bad HP into 0), so every field is
 * strict here: a value of another type is a 400, never turned into something
 * else.
 */
export const StashEnemyInputSchema = StashEnemySchema.extend({
  maxHp: z.number().int().min(0).default(0),
  role: z.string().default(""),
  disposition: z.string().default(""),
  armor: z.string().default(""),
  weapon: z.string().default(""),
  atkBonus: z.string().default(""),
  dmg: z.string().default(""),
  notes: z.string().default(""),
});
export type StashEnemy = z.infer<typeof StashEnemySchema>;
/**
 * What every session shares about a place. Place names are unique in a
 * campaign's stash (trimmed, in any case; a unique index holds it), so a
 * name always means one place.
 */
export const StashPlaceSchema = SessionPlaceSchema.pick({ name: true, description: true }).extend({
  name: z.string().trim().min(1),
  // The wiki page about the place, by slug (none: null or left out).
  wikiSlug: z.union([z.string().regex(SLUG_RE), z.null()]).optional().catch(null),
});
/** The unique index on a campaign's place names; a write it refuses is a placeNameTaken error. */
export const PLACE_NAME_INDEX = "idx_campaign_items_place_name";
/** A stash place as a request writes it. */
export const StashPlaceInputSchema = StashPlaceSchema.extend({
  description: z.string().default(""),
  wikiSlug: z.string().max(200).regex(SLUG_RE).nullable().default(null),
});
export type StashQuest = z.infer<typeof StashQuestSchema>;
export type StashPlace = z.infer<typeof StashPlaceSchema>;
export type StashNpc = z.infer<typeof StashNpcSchema>;
export type StashEquipment = z.infer<typeof StashEquipmentSchema>;

/** The fields of a placement that are stash content (the rest is about the placement). */
export const STASH_QUEST_KEYS = Object.keys(StashQuestSchema.shape) as (keyof SessionItem & string)[];
export const STASH_EQUIPMENT_KEYS = Object.keys(StashEquipmentSchema.shape) as (keyof SessionEquipment & string)[];
export const STASH_NPC_KEYS = Object.keys(StashNpcSchema.shape) as (keyof typeof StashNpcSchema.shape)[];
/** The fields of an enemy that come from its template (all but HP, status and the source). */
export const STASH_ENEMY_KEYS = Object.keys(StashEnemySchema.shape) as (keyof StashEnemy)[];
/** The fields of a visit that are the place's (copied from the entry; the wiki page stays on the entry). */
export const STASH_PLACE_KEYS = ["name", "description"] as const satisfies readonly (keyof StashPlace & keyof SessionPlace)[];

/**
 * Set on an NPC entry made from a session's own copy of an NPC: a card stored
 * before NPCs were stash entries, linked at the session's next save. A one-off
 * data migration merges such entries by name with
 * the other copies of the NPC and clears the mark. An entry without it was
 * made on purpose (the stash page, a new card, the MCP) and is never merged.
 */
export const NPC_FROM_COPY_KEY = "fromSessionCopy";

/** What the code needs to know about one kind of stash entry. */
export type StashKindSpec = {
  /**
   * The session data list its placements live in, or null for a kind that is
   * never placed (an enemy template is copied into an encounter instead).
   */
  sessionKey: "items" | "equipment" | "npcs" | "places" | null;
  /** Its content as stored (reads; tolerant where the character schemas are). */
  contentSchema: z.ZodType<Record<string, unknown>>;
  /** Its content as a request writes it. */
  inputSchema: z.ZodType<Record<string, unknown>>;
  /** Whether it can be handed to a character (questItems or dmEquipment). */
  giveable: boolean;
  /** Whether one session may place it more than once ("Take from the stash" offers it again). */
  repeatable: boolean;
  /**
   * The kinds counted together against the campaign's stash limit
   * (stashPerCampaign): items, equipment, enemy templates and places share
   * one count, NPCs have their own, so the NPC entries every session save
   * makes do not use up the room for items.
   */
  limitGroup: "things" | "npcs";
};

/**
 * One row per stash kind: everything that differs between the kinds is read
 * from here, so a new kind is a new row instead of conditions spread through
 * the code.
 */
export const STASH_KIND_TABLE: Record<StashKind, StashKindSpec> = {
  quest: {
    sessionKey: "items",
    contentSchema: StashQuestSchema,
    inputSchema: StashQuestSchema,
    giveable: true,
    repeatable: false,
    limitGroup: "things",
  },
  equipment: {
    sessionKey: "equipment",
    contentSchema: StashEquipmentSchema,
    inputSchema: StashEquipmentInputSchema,
    giveable: true,
    repeatable: false,
    limitGroup: "things",
  },
  npc: {
    sessionKey: "npcs",
    contentSchema: StashNpcSchema,
    inputSchema: StashNpcInputSchema,
    // An NPC is met, never held, and may show up more than once in a session.
    giveable: false,
    repeatable: true,
    limitGroup: "npcs",
  },
  enemy: {
    // Copied into encounters, never placed or handed out: the visibility is
    // never used, since nothing places it.
    sessionKey: null,
    contentSchema: StashEnemySchema,
    inputSchema: StashEnemyInputSchema,
    giveable: false,
    repeatable: true,
    // The DM makes every template on purpose (no save makes them), so they
    // count with items and equipment.
    limitGroup: "things",
  },
  place: {
    sessionKey: "places",
    contentSchema: StashPlaceSchema,
    inputSchema: StashPlaceInputSchema,
    // A place is visited, never held, and a session may visit it more than once.
    giveable: false,
    repeatable: true,
    limitGroup: "things",
  },
};

type SessionKey = NonNullable<StashKindSpec["sessionKey"]>;

/** The session data lists that hold stash placements, one per kind that is placed. */
export const STASH_SESSION_KEYS: SessionKey[] = STASH_KINDS.map((k) => STASH_KIND_TABLE[k].sessionKey).filter(
  (k): k is SessionKey => k !== null,
);

/** Whether entries of this kind are placed in sessions (an enemy template is not). */
export const isPlaceableKind = (kind: StashKind): boolean => STASH_KIND_TABLE[kind].sessionKey !== null;

/** The kinds counted together with `kind` against the stash limit (see limitGroup). */
export const stashKindsCountedWith = (kind: StashKind): StashKind[] =>
  STASH_KINDS.filter((k) => STASH_KIND_TABLE[k].limitGroup === STASH_KIND_TABLE[kind].limitGroup);

export const isStashKind = (k: string): k is StashKind => (STASH_KINDS as readonly string[]).includes(k);

export const StashContentSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("quest"), data: StashQuestSchema }),
  z.object({ kind: z.literal("equipment"), data: StashEquipmentInputSchema }),
  z.object({ kind: z.literal("npc"), data: StashNpcInputSchema }),
  z.object({ kind: z.literal("enemy"), data: StashEnemyInputSchema }),
  z.object({ kind: z.literal("place"), data: StashPlaceInputSchema }),
]);
export type StashContent = z.infer<typeof StashContentSchema>;

/** Where an entry is placed: one session placement. */
export type StashPlacement = {
  sessionId: number;
  sessionNumber: number;
  sessionTitle: string;
  /** The scene (encounter) it is in, by name, or null when it is in none. */
  scene: string | null;
  plannedLocation: string;
  day: string | null;
  time: string | null;
  /** Items only: found in play (null for equipment). */
  found: boolean | null;
  /** NPCs only: met in play (null for the other kinds). */
  met: boolean | null;
  /** Places only: visited in play (null for the other kinds). */
  visited: boolean | null;
  /** The characters holding it, by name. */
  givenTo: string[];
  visibleTo: string | string[];
};

/**
 * An enemy copied from a template, by encounter: in which session and scene
 * (the encounter is the scene) and how many. Copies do not keep the template
 * in use, so they never stop it from being deleted.
 */
export type StashEnemyUse = {
  sessionId: number;
  sessionNumber: number;
  sessionTitle: string;
  scene: string | null;
  day: string | null;
  time: string | null;
  count: number;
};

/** Something in a session that links to a place by its id: a scene, an NPC, an item, a read-aloud... */
export type StashLink = {
  sessionId: number;
  sessionNumber: number;
  sessionTitle: string;
  /** The session data list it is in. */
  list: "encounters" | "npcs" | "items" | "equipment" | "readAloud" | "eventLog" | "turningPoints";
  /** Its name (or title, or text). */
  name: string;
};

/** Who holds an entry: a character in the campaign. */
export type StashHolder = { characterId: number; characterName: string; archived: boolean };

export type StashEntry = {
  id: number;
  kind: StashKind;
  data: Record<string, unknown>;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  placements: StashPlacement[];
  holders: StashHolder[];
  /** Enemy templates only: the encounters with copies of it (empty for the other kinds). */
  uses: StashEnemyUse[];
  /** Places only: what links to the place in the sessions (empty for the other kinds). */
  links: StashLink[];
  /**
   * A session or character in the trash places, links to or holds it. It
   * cannot be deleted then (deleteStashEntry), so it is not "only in the stash".
   */
  inTrash: boolean;
  /** Equipment only: its price, stock and tick in the custom shop (null for the other kinds). */
  shop: StashShop | null;
};

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

/**
 * Who sees a new placement unless the DM says otherwise: only the DM, for
 * every kind, as with everything the DM creates in the web.
 * Placing from the stash is the web's alone.
 */
export const DEFAULT_PLACEMENT_VISIBILITY: string = NEW_ENTRY_VISIBILITY;

export const PlaceStashEntrySchema = z.object({
  sessionId: z.number().int().positive(),
  plannedLocation: z.string().max(200).default(""),
  day: z.string().max(10).nullable().default(null),
  time: z.string().max(20).nullable().default(null),
  // Left out: DEFAULT_PLACEMENT_VISIBILITY.
  visibleTo: z.union([z.string(), z.array(z.string())]).optional(),
  notes: z.string().max(5000).default(""),
});
export type PlaceStashEntryInput = z.infer<typeof PlaceStashEntrySchema>;

export const GiveStashEntrySchema = z.object({
  characterId: z.number().int().positive(),
});
