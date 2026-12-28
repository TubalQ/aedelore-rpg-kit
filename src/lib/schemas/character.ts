import { z } from "zod";
import { REST_KINDS } from "@/lib/domain/rest";
import { tolerantArray } from "@/lib/schemas/tolerant";
import { RESERVED_CHARACTER_NAME_MESSAGE, isReservedCharacterName } from "@/lib/schemas/visibility";
import { isKnownAbility } from "@/lib/domain/attributes";
import { GearRefSchema } from "@/lib/schemas/shop";
import { INVENTORY_LIMITS, PACK_ROW_ID_PATTERN, PackRowIdSchema } from "@/lib/schemas/pack-row";

// ---------------------------------------------------------------------------
// Race / class / religion AND attribute/skill names are all runtime-editable
// game data (added via the game system editor at /system-admin), so every field
// keyed by them must accept ANY string rather than a build-time frozen z.enum.
// With a frozen enum, an editor-added name would fail validation: a save with
// it would be refused (the strict write form, sanitizeDataPatch), and because
// CharacterData uses `.catch(...)` a stored one would read as blank.
// (Attribute/skill VALUE maps use z.string() keys below.)
// ---------------------------------------------------------------------------

const RaceEnum = z.string();
const ClassEnum = z.string();
const ReligionEnum = z.string();

// ---------------------------------------------------------------------------
// Sub-schemas for character data
// ---------------------------------------------------------------------------

export const EQUIPMENT_TYPES = ["weapon", "armor", "shield", "misc"] as const;
export type EquipmentType = (typeof EQUIPMENT_TYPES)[number];

export const RARITIES = ["common", "enchanted", "rare", "legendary"] as const;
export type Rarity = (typeof RARITIES)[number];

// `stashId` links the copy on a character to its campaign stash entry
// (campaign_items.id): the entry's content is read from the stash, so an edit
// there reaches every character holding it.
export const QuestItemSchema = z.object({
  name: z.string().min(1),
  description: z.string().catch(""),
  sessionName: z.string().optional(),
  stashId: z.number().int().positive().optional().catch(undefined),
});

// A bonus is stored as {stat, value}. Older writers (MCP) sent the display form
// "+1 Intelligence"; that is converted here instead of failing the element.
function bonusFromString(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  const match = raw.trim().match(/^([+-]?\d+)\s+(.+)$/);
  return match ? { stat: match[2].trim(), value: Number(match[1]) } : raw;
}

export const DmEquipmentBonusSchema = z.preprocess(
  bonusFromString,
  z.object({
    stat: z.string().catch(""),
    value: z.coerce.number().catch(0),
  }),
);

export type DmEquipmentBonus = z.infer<typeof DmEquipmentBonusSchema>;

export const DmEquipmentSchema = z.object({
  name: z.string().min(1),
  type: z.enum(EQUIPMENT_TYPES).catch("misc"),
  baseWeapon: z.string().optional(),
  atkBonus: z.string().optional(),
  /**
   * For a weapon: the attribute whose modifier is added to ATK, in the format
   * of a weapon's `ability` ("Strength", or "Strength/Dexterity" for the best
   * of them). Missing or "" adds none: ATK is then atkBonus alone.
   */
  ability: z.string().optional().catch(undefined),
  damage: z.string().optional(),
  range: z.string().optional(),
  breakVal: z.string().optional(),
  advantage: z.string().optional(),
  baseArmor: z.string().optional(),
  bodypart: z.string().optional(),
  hp: z.number().optional(),
  maxHp: z.number().optional(),
  ac: z.number().optional(),
  disadvantage: z.string().optional(),
  description: z.string().optional(),
  sessionName: z.string().optional(),
  bonuses: tolerantArray(DmEquipmentBonusSchema).optional(),
  specialEffect: z.string().optional(),
  rarity: z.enum(RARITIES).optional().catch(undefined),
  /** For misc equipment: the sort it is worn as (a name from the system's wearSlots, like bodypart). */
  wearSlot: z.string().optional().catch(undefined),
  stashId: z.number().int().positive().optional().catch(undefined),
});

export type DmEquipment = z.infer<typeof DmEquipmentSchema>;

/**
 * DM equipment as a request writes it: the stored shape, with `ability`
 * checked against the system's attributes (the read schema keeps whatever is
 * stored). Every route runs on the live game data (withApi makes it active),
 * so an attribute an admin added counts.
 */
export const DmEquipmentInputSchema = DmEquipmentSchema.extend({
  ability: z
    .string()
    .max(200)
    .refine(isKnownAbility, { message: "Unknown attribute: use the system's attribute names, joined with / for the best of several" })
    .optional(),
});

// A misc piece of DM equipment (ring, amulet, cloak ...) the character has on.
// Wearing it is only this reference: the bonuses and the sort (necklace, ring,
// trinket) are always read from the DM equipment itself.
export const WornItemSchema = z.object({
  name: z.string().min(1),
  stashId: z.number().int().positive().optional().catch(undefined),
});
export type QuestItem = z.infer<typeof QuestItemSchema>;

// The player's own pack: things the player writes in themselves, not
// handed out by the DM and not stash entries. The owner edits it freely; a
// player hands a pack item (or some of a stack) to another character in the
// same campaign through POST /api/characters/[id]/give.
export { INVENTORY_LIMITS };
/**
 * A character's try at stealing since its last long rest: null when
 * it has not tried. `opened` is a bag it got into unnoticed; `done` is a try
 * spent (a failed roll, a theft, or a bag left without taking anything),
 * until the next long rest. `openedAt` is when the open succeeded (an ISO
 * time, the database's clock): the bag stays open for the rules'
 * bagOpenMinutes from then. A state without it, or with one that does not
 * read as a time, is a bag whose time ran out (lib/domain/steal.ts).
 */
export const StealStateSchema = z
  .object({
    targetId: z.number().int().positive(),
    opened: z.boolean(),
    done: z.boolean(),
    openedAt: z.iso.datetime({ offset: true }).optional().catch(undefined),
  })
  .nullable()
  .default(null)
  .catch(null);
export type StealState = z.infer<typeof StealStateSchema>;

// A pack row's id: lib/schemas/pack-row.ts.
export { PACK_ROW_ID_PATTERN, PackRowIdSchema };

const InventoryItemFields = {
  // A malformed id reads as none and the row is kept. The read never makes
  // one up: a save's base is compared with what the read gives.
  id: PackRowIdSchema.optional().catch(undefined),
  name: z.string().trim().min(1).max(INVENTORY_LIMITS.name),
  description: z.string().max(INVENTORY_LIMITS.description).catch(""),
  quantity: z.coerce.number().int().min(1).max(INVENTORY_LIMITS.quantity).default(1).catch(1),
  // A row the shop put there, or a piece taken off: the base weapon,
  // armor or shield it is, so it can be equipped from the pack.
  ref: GearRefSchema.optional().catch(undefined),
  // Starting gear taken off: a new race or class takes the row back.
  // Never given along: a give or a theft makes the recipient's row without it.
  starting: z.literal(true).optional().catch(undefined),
  // A free pick taken off (worn gear picked freely, not the character's own):
  // a row with a `ref` that can be equipped again, stays not owned when worn,
  // is never sold and stacks only with other free rows. A row with a `ref`
  // and without the marker is owned (rows from before the marker included).
  free: z.literal(true).optional().catch(undefined),
};

/**
 * A pack row, read as a loose object: a key this code does not know (one a
 * newer release writes) is kept, so code that rewrites or moves a row never
 * drops what it did not write. A save stores what this read gives.
 */
export const InventoryItemSchema = z.looseObject(InventoryItemFields);
// The type comes from the strict shape: a loose object's type takes any key,
// so a misspelled field would compile.
export type InventoryItem = z.output<z.ZodObject<typeof InventoryItemFields>>;

// The potions a character carries, by potion id: whole numbers from 0.
// Read tolerantly (a bad count reads as 0, a bad map as none); a write
// refuses a bad count (writeSchema drops the catches).
export const POTION_COUNT_MAX = 999;
/** The longest potion id: a key of a character's counts, and of the potions kind. */
export const POTION_ID_MAX = 64;
export const PotionCountsSchema = z
  .record(z.string().min(1).max(POTION_ID_MAX), z.coerce.number().int().min(0).max(POTION_COUNT_MAX).catch(0))
  .default({})
  .catch({});

// Härdade fält: migrerad/äldre data kan ha null i obligatoriska tal/strängar. `.catch`
// gör att ett trasigt fält självläker till default i stället för att fälla HELA
// karaktärs-parsningen (som annars gör att bladet renderas tomt - se character-sheet).
const EquippedWeaponSchema = z.object({
  name: z.string().catch(""),
  damage: z.string().catch(""),
  bonus: z.string().catch(""),
  range: z.string().catch(""),
  break: z.coerce.number().catch(0),
  advantage: z.string().optional(),
  disadvantage: z.string().optional(),
  bonuses: tolerantArray(DmEquipmentBonusSchema).optional(),
  specialEffect: z.string().optional(),
  // The DM equipment it was equipped from: bonuses follow the stash
  // entry also after a rename. Copies equipped before this match by name.
  stashId: z.number().int().positive().optional().catch(undefined),
  /** Put on from the pack: taken off or swapped, it goes back there. */
  owned: z.literal(true).optional().catch(undefined),
  /** Part of the character's starting set: a new race or class takes it back instead of packing it. */
  starting: z.literal(true).optional().catch(undefined),
});

const EquippedArmorSchema = z.object({
  name: z.string().catch(""),
  bodypart: z.string().catch(""),
  ac: z.coerce.number().catch(0),
  hp: z.coerce.number().catch(0),
  maxHp: z.coerce.number().catch(0),
  disadvantage: z.string().nullable().catch(null),
  advantage: z.string().optional(),
  bonuses: tolerantArray(DmEquipmentBonusSchema).optional(),
  specialEffect: z.string().optional(),
  // The DM equipment it was equipped from: bonuses follow the stash
  // entry also after a rename. Copies equipped before this match by name.
  stashId: z.number().int().positive().optional().catch(undefined),
  /** Put on from the pack: taken off or swapped, it goes back there. */
  owned: z.literal(true).optional().catch(undefined),
  /** Part of the character's starting set: a new race or class takes it back instead of packing it. */
  starting: z.literal(true).optional().catch(undefined),
});

const EquippedShieldSchema = z.object({
  name: z.string().catch(""),
  ac: z.coerce.number().catch(0),
  hp: z.coerce.number().catch(0),
  maxHp: z.coerce.number().catch(0),
  damage: z.string().catch(""),
  disadvantage: z.string().nullable().catch(null),
  advantage: z.string().optional(),
  bonuses: tolerantArray(DmEquipmentBonusSchema).optional(),
  specialEffect: z.string().optional(),
  // The DM equipment it was equipped from: bonuses follow the stash
  // entry also after a rename. Copies equipped before this match by name.
  stashId: z.number().int().positive().optional().catch(undefined),
  /** Put on from the pack: taken off or swapped, it goes back there. */
  owned: z.literal(true).optional().catch(undefined),
  /** Part of the character's starting set: a new race or class takes it back instead of packing it. */
  starting: z.literal(true).optional().catch(undefined),
});

// Keys are attribute/skill NAMES, which are now live-editable data (not a fixed
// enum). Using z.string() keys (instead of z.enum(ATTRIBUTE_NAMES)) means an
// admin-added attribute never fails validation and blanks the whole map via the
// `.catch({})` on the field, like race, class and religion.
const AttributeValues = z.record(
  z.string(),
  z.number().int().min(0).optional().default(0),
);

const SkillValues = z.record(
  z.string(),
  z.number().int().min(0).optional().default(0),
);

const SpellSlotSchema = z.object({
  name: z.string().catch(""),
  selected: z.boolean().catch(false),
});

const RelationshipSchema = z.object({
  name: z.string().min(1),
  relation: z.string().catch(""),
  notes: z.string().catch(""),
  archived: z.boolean().catch(false),
});

const TransformStateSchema = z.object({
  active: z.string().nullable().default(null),
  charges: z.number().int().min(0).default(2),
  maxCharges: z.number().int().min(0).default(2),
  originalData: z.record(z.string(), z.unknown()).default({}),
});

// ---------------------------------------------------------------------------
// Character data (stored as JSONB in the `characters.data` column)
// ---------------------------------------------------------------------------

export const CharacterDataSchema = z.object({
  // Varje fält har `.catch(default)`: ett trasigt/oväntat värde (t.ex. migrerad data,
  // omdöpt ras, null där ett tal väntas) degraderar då till sitt default i stället för
  // att fälla HELA karaktärs-parsningen → bladet blir aldrig tomt. Tal `.coerce`:as så
  // "24"/null självläker till tal. (Se character-sheet: safeParse-fail → tomma defaults.)
  race: RaceEnum.nullable().default(null).catch(null),
  class: ClassEnum.nullable().default(null).catch(null),
  religion: ReligionEnum.nullable().default(null).catch(null),
  background: z.string().default("").catch(""),
  avatarSeed: z.string().default("").catch(""),
  avatarImage: z.string().default("").catch(""),

  attributes: AttributeValues.default({}).catch({}),
  skills: SkillValues.default({}).catch({}),

  hp: z.coerce.number().int().min(0).default(0).catch(0),
  maxHp: z.coerce.number().int().min(0).default(0).catch(0),
  arcana: z.coerce.number().int().min(0).default(0).catch(0),
  maxArcana: z.coerce.number().int().min(0).default(0).catch(0),
  weakened: z.coerce.number().int().min(0).default(0).catch(0),
  /** @deprecated v1 field, read by nothing and written by no save: the cap is the rules block's `weakened.max` (getRules().weakened.max). Kept so an old row still reads. */
  maxWeakened: z.coerce.number().int().min(0).default(0).catch(0),
  willpower: z.coerce.number().int().min(0).default(0).catch(0),
  /** @deprecated v1 field, read by nothing and written by no save: the cap is the rules block's `willpower.max` (getRules().willpower.max). Kept so an old row still reads. */
  maxWillpower: z.coerce.number().int().min(0).default(0).catch(0),
  bleed: z.coerce.number().int().min(0).default(0).catch(0),
  worthiness: z.coerce.number().int().default(0).catch(0),
  // The Void corruption step: 0 no stage, n = the n-th stage of the
  // voidCorruption kind (lib/domain/void-corruption.ts). Only the campaign's
  // DM changes it, through the DM endpoint (dmSetVoidCorruption); a value
  // above the stages reads as the last stage.
  voidCorruption: z.coerce.number().int().min(0).default(0).catch(0),
  // Stealing from companions: this character's try since its last
  // long rest. Only the steal endpoint, a long rest and the DM change it.
  stealing: StealStateSchema,
  // In a campaign whose rules make the DM release the long rest: the
  // campaign whose DM released it, until this character rests. Only for that
  // campaign: a character that moves on does not take a release with it.
  // Only the DM endpoint and a long rest change it.
  longRestReleasedIn: z.number().int().positive().nullable().default(null).catch(null),
  // The starting gold a new race or class took that the gold could not pay
  // (it stops at 0): the next change subtracts it first, so changing back
  // never gives more than the character had (goldForNewChoice). Only that
  // change writes it.
  startingGoldOwed: z.coerce.number().int().min(0).default(0).catch(0),
  // The purse: gold, silver and copper, each counted on its own; the sheet
  // does not change one coin into another. The DM's shop does, at the rates of the rules' shop block (lib/domain/shop.ts). Each
  // is held to the rules' gold.max.
  gold: z.coerce.number().int().min(0).default(0).catch(0),
  silver: z.coerce.number().int().min(0).default(0).catch(0),
  copper: z.coerce.number().int().min(0).default(0).catch(0),
  food: z.coerce.number().int().min(0).default(0).catch(0),

  // Arrays are parsed per element (tolerantArray): one bad element is dropped
  // instead of blanking the whole list, which the next save would then persist.
  spells: tolerantArray(SpellSlotSchema),
  equippedWeapons: tolerantArray(EquippedWeaponSchema),
  equippedArmor: tolerantArray(EquippedArmorSchema),
  equippedShield: EquippedShieldSchema.nullable().default(null).catch(null),
  wornItems: tolerantArray(WornItemSchema),

  questItems: tolerantArray(QuestItemSchema),
  questItemsArchived: tolerantArray(QuestItemSchema),
  dmEquipment: tolerantArray(DmEquipmentSchema),
  inventory: tolerantArray(InventoryItemSchema),
  // The potions carried: a count per potion id of the potions kind
  // (lib/domain/potions.ts). An id the game no longer lists is kept and still
  // shows; a count above the potion's cap is refused on save.
  potions: PotionCountsSchema,
  relationships: tolerantArray(RelationshipSchema),
  transformState: TransformStateSchema.default({ active: null, charges: 2, maxCharges: 2, originalData: {} }).catch({ active: null, charges: 2, maxCharges: 2, originalData: {} }),
});

// The pack rows are typed by the strict shape (InventoryItem): the read keeps
// unknown keys at runtime, but code that builds or rewrites a row must still
// be checked for a misspelled field.
export type CharacterData = Omit<z.infer<typeof CharacterDataSchema>, "inventory"> & {
  inventory: InventoryItem[];
};

// ---------------------------------------------------------------------------
// API request schemas
// ---------------------------------------------------------------------------

// A character's name is matched against session visibility, where "dm" and
// "all" mean something else (see ./visibility.ts). Stored without surrounding
// spaces. The rename fields read their limits from here (lib/character/name.ts).
export const CharacterNameSchema = z
  .string()
  .trim()
  .min(1, "Character name is required")
  .max(100)
  .refine((name) => !isReservedCharacterName(name), RESERVED_CHARACTER_NAME_MESSAGE);

export const CreateCharacterSchema = z.object({
  name: CharacterNameSchema,
  campaignId: z.number().int().positive().nullable().default(null),
  /**
   * The wizard's choices: with them the character
   * is created finished, in one write, or not at all. Race and class are
   * checked against the live game data by the route; `data` like a PUT's
   * (sanitizeDataPatch), and applied after the starting data.
   */
  raceClass: z.lazy(() => ApplyRaceClassSchema).optional(),
  data: z.record(z.string(), z.unknown()).optional(),
});

export type CreateCharacterInput = z.infer<typeof CreateCharacterSchema>;

export const UpdateCharacterSchema = z.object({
  name: CharacterNameSchema.optional(),
  data: z.record(z.string(), z.unknown()).optional(),
  // What each changed data key was when the caller started changing it: the
  // save is then merged against the stored value instead of overwriting it
  // (mergeAgainstBase).
  base: z.record(z.string(), z.unknown()).optional(),
  // Data keys a failed save already tried to write (its answer may have been lost).
  tried: z.record(z.string(), z.unknown()).optional(),
  campaignId: z.number().int().positive().nullable().optional(),
});

export type UpdateCharacterInput = z.infer<typeof UpdateCharacterSchema>;

/** A rest on the sheet: POST /api/characters/{id}/rest. */
export const RestSchema = z.object({ kind: z.enum(REST_KINDS) }).strict();

export type RestInput = z.infer<typeof RestSchema>;

/** Drinking one potion from the sheet: POST /api/characters/{id}/potion, the potion by its id. */
export const UsePotionSchema = z.object({ potionId: z.string().min(1).max(POTION_ID_MAX) }).strict();

export type UsePotionInput = z.infer<typeof UsePotionSchema>;

export const ApplyRaceClassSchema = z.object({
  race: z.string().min(1),
  class: z.string().min(1),
  religion: z.string().min(1).optional(),
});

export type ApplyRaceClassInput = z.infer<typeof ApplyRaceClassSchema>;

export const LOCK_STEPS = ["raceClass", "attributes", "abilities"] as const;

export type LockStep = (typeof LOCK_STEPS)[number];

export const LockStepSchema = z.object({
  step: z.enum(LOCK_STEPS),
  locked: z.boolean(),
});

export type LockStepInput = z.infer<typeof LockStepSchema>;

// Spending XP raises attributes/skills past the creation cap. The payload
// carries the *deltas* (points to add per field); each point costs XP_PER_POINT.
// Value type is optional so a partial record (e.g. only attributes) validates -
// see rule 11 (z.record with enum keys).
export const SpendXpSchema = z.object({
  attributes: z.record(
    z.string(),
    z.number().int().min(0).optional(),
  ).optional(),
  skills: z.record(
    z.string(),
    z.number().int().min(0).optional(),
  ).optional(),
});

export type SpendXpInput = z.infer<typeof SpendXpSchema>;

export const DmGiveXpSchema = z.object({
  characterId: z.number().int().positive(),
  // Negative amounts take XP back (e.g. a mistake); the query never lets total
  // XP drop below what the character has already spent.
  amount: z.number().int().min(-10_000).max(10_000).refine((n) => n !== 0, "Amount must not be 0"),
});

export type DmGiveXpInput = z.infer<typeof DmGiveXpSchema>;

export const DmResetXpSchema = z.object({
  characterId: z.number().int().positive(),
});

export type DmResetXpInput = z.infer<typeof DmResetXpSchema>;

// `move`: hand it over, everyone else in the campaign who holds the same
// stash entry loses it. Without it the others keep theirs (shared).
export const DmGiveItemSchema = z.object({
  characterId: z.number().int().positive(),
  item: QuestItemSchema,
  move: z.boolean().optional(),
});

export type DmGiveItemInput = z.infer<typeof DmGiveItemSchema>;

// Taking back matches on the stash entry when `stashId` is given (survives a
// rename in the stash), otherwise on the name.
export const DmRemoveItemSchema = z.object({
  characterId: z.number().int().positive(),
  itemName: z.string().min(1),
  stashId: z.number().int().positive().optional(),
});

export type DmRemoveItemInput = z.infer<typeof DmRemoveItemSchema>;

export const DmGiveEquipmentSchema = z.object({
  characterId: z.number().int().positive(),
  equipment: DmEquipmentInputSchema,
  move: z.boolean().optional(),
});

export type DmGiveEquipmentInput = z.infer<typeof DmGiveEquipmentSchema>;

export const DmRemoveEquipmentSchema = z.object({
  characterId: z.number().int().positive(),
  equipmentName: z.string().min(1),
  stashId: z.number().int().positive().optional(),
});

export type DmRemoveEquipmentInput = z.infer<typeof DmRemoveEquipmentSchema>;

export const DmSetLocksSchema = z.object({
  characterId: z.number().int().positive(),
  raceClassLocked: z.boolean().optional(),
  attributesLocked: z.boolean().optional(),
  abilitiesLocked: z.boolean().optional(),
});

export type DmSetLocksInput = z.infer<typeof DmSetLocksSchema>;

// Either a new value (hp) or a change (delta). The +/- buttons send a delta,
// counted on the stored value: an absolute value from the button's local copy
// dropped one of two quick clicks and overwrote what the player had changed.
export const DmUpdateHpSchema = z
  .object({
    characterId: z.number().int().positive(),
    hp: z.number().int().optional(),
    delta: z.number().int().optional(),
  })
  .refine((v) => (v.hp === undefined) !== (v.delta === undefined), "Send hp or delta");

export type DmUpdateHpInput = z.infer<typeof DmUpdateHpSchema>;

// The DM sets the Void corruption step (level) or moves it (delta), like HP:
// the sheet's buttons send a delta, counted on the stored value. The highest
// step is the number of stages in the live game data, checked by the route.
export const DmSetVoidCorruptionSchema = z
  .object({
    characterId: z.number().int().positive(),
    level: z.number().int().min(0).optional(),
    delta: z.number().int().min(-10).max(10).optional(),
  })
  .refine((v) => (v.level === undefined) !== (v.delta === undefined), "Send level or delta");

export type DmSetVoidCorruptionInput = z.infer<typeof DmSetVoidCorruptionSchema>;

// The DM releases the character from the Void: the step back to 0 from any
// stage, also the one where the DM takes over (dmReleaseVoidCorruption).
export const DmReleaseVoidCorruptionSchema = z.object({
  characterId: z.number().int().positive(),
});

// The DM changes stats by deltas (see dmAdjustStats): +n raises, -n lowers.
const statDelta = z.number().int().min(-100).max(100);
export const DmAdjustStatsSchema = z.object({
  characterId: z.number().int().positive(),
  attributes: z.record(z.string(), statDelta).optional(),
  skills: z.record(z.string(), statDelta).optional(),
});

export type DmAdjustStatsInput = z.infer<typeof DmAdjustStatsSchema>;

export const DmUpdateEquipmentHpSchema = z.object({
  characterId: z.number().int().positive(),
  equipmentIndex: z.number().int().min(0),
  /** Identifies the piece; the index alone could point at another one. */
  stashId: z.number().int().positive().optional(),
  name: z.string().optional(),
  hp: z.number().int().min(0),
});

export type DmUpdateEquipmentHpInput = z.infer<typeof DmUpdateEquipmentHpSchema>;

// ---------------------------------------------------------------------------
// Full character (row from DB + parsed data)
// ---------------------------------------------------------------------------

export const CharacterSchema = z.object({
  id: z.number().int(),
  userId: z.string().uuid(),
  campaignId: z.number().int().nullable(),
  name: z.string(),
  data: CharacterDataSchema,
  xp: z.number().int(),
  xpSpent: z.number().int(),
  raceClassLocked: z.boolean(),
  attributesLocked: z.boolean(),
  abilitiesLocked: z.boolean(),
  locksDmHeld: z.boolean(),
  createdAt: z.date(),
  updatedAt: z.date(),
  deletedAt: z.date().nullable(),
});

export type Character = z.infer<typeof CharacterSchema>;

/**
 * A character as the API returns it: JSON (dates are ISO strings), `data`
 * already parsed with CharacterDataSchema on the server, plus view fields.
 */
export type CharacterResponse = Omit<Character, "createdAt" | "updatedAt" | "deletedAt"> & {
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  /** The viewer is the campaign's DM (not the owner): locks are bypassed. */
  viewerIsDm?: boolean;
  /** The viewer is the DM of the character's campaign, also of their own character (Worthiness). */
  viewerRunsCampaign?: boolean;
  /** Name of the campaign the character belongs to (list view). */
  campaignName?: string | null;
};

// ---------------------------------------------------------------------------
// A player gives something to another character in the same campaign.
// Always a move: the giver no longer holds it. Quest items and DM equipment
// keep their stash entry (stashId); a held row without one (given before
// every item was a stash entry) is matched on its name. A pack item is named
// by its row id only: the id is the row's identity within the pack, so
// neither its index nor its name is sent, and `count` of a stack is given
// (the whole stack by default).
// ---------------------------------------------------------------------------

/** How a request names a pack row: its id (lib/character/pack.ts, findPackRow). */
const PackRowRefFields = {
  rowId: PackRowIdSchema,
};

const HeldGiveRef = {
  name: z.string().min(1),
  stashId: z.number().int().positive().optional(),
};

export const PlayerGiveItemSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("quest"), ...HeldGiveRef }),
  z.object({ kind: z.literal("equipment"), ...HeldGiveRef }),
  z.object({
    kind: z.literal("inventory"),
    ...PackRowRefFields,
    count: z.number().int().min(1).max(INVENTORY_LIMITS.quantity).optional(),
  }),
]);
export type PlayerGiveItem = z.infer<typeof PlayerGiveItemSchema>;
/** A pack row as a give, a steal or a sale names it. */
export type PackRowRef = Pick<Extract<PlayerGiveItem, { kind: "inventory" }>, "rowId">;

export const PlayerGiveSchema = z.object({
  toCharacterId: z.number().int().positive(),
  item: PlayerGiveItemSchema,
});
export type PlayerGive = z.infer<typeof PlayerGiveSchema>;

/** What a thief may take: an active quest item, DM equipment or a pack row. A pack row goes whole. */
export const StealItemSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("quest"), ...HeldGiveRef }).strict(),
  z.object({ kind: z.literal("equipment"), ...HeldGiveRef }).strict(),
  z.object({ kind: z.literal("inventory"), ...PackRowRefFields }).strict(),
]);
export type StealItem = z.infer<typeof StealItemSchema>;

export const StealActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("open"), targetId: z.number().int().positive() }).strict(),
  z.object({ action: z.literal("take"), item: StealItemSchema }).strict(),
  // The owner has read that someone tried to steal from the character.
  z.object({ action: z.literal("seen") }).strict(),
  // The thief closed the dialog with a bag open: the try ends without a roll.
  z.object({ action: z.literal("close") }).strict(),
]);
export type StealAction = z.infer<typeof StealActionSchema>;
