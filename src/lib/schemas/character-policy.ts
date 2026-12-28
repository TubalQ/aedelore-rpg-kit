import { POTION_COUNT_MAX, type CharacterData, type LockStep } from "@/lib/schemas/character";

// ---------------------------------------------------------------------------
// The key policy: for every key of CharacterData, who writes it, how a
// save merges it against what is stored meanwhile, what bounds it keeps, which
// lock step holds it and which keys a single change spans with it. The lists
// the save path uses (the DM's keys, the endpoint keys, the per-key maps, the
// groups kept together, the lock lists, the rule ranges) are derived from it,
// so a new CharacterData key is a compile error until it has a policy.
//
// Imports only types and a constant from the schema, so the sheet
// (character-patch.ts) can use it in the browser.
// ---------------------------------------------------------------------------

/**
 * Who writes a key with a save of the sheet (PUT):
 * - sheet: the owner and the campaign's DM;
 * - dmInCampaign: the owner outside a campaign, only the DM inside one;
 * - dmHeld: the DM hands out; the player only moves between the key's lists;
 * - dm: only the campaign's DM (a player's save of it is ignored);
 * - endpoint: no save, the DM's included; only its own endpoint writes it.
 */
export type KeyWriter = "sheet" | "dmInCampaign" | "dmHeld" | "dm" | "endpoint";

/** A range of the rules block (ruleRange in domain/rules.ts). */
export type RuleRange = "willpower" | "bleed" | "weakened" | "worthiness" | "coin";

/** Keys a single change spans: if one of them conflicts, none is written (mergeAgainstBase). */
export type MergeGroup = "questLists" | "transform" | "pack" | "newClass" | "newRace";

/** The bounds of a number. */
export interface NumberBounds {
  /** The least a merged value keeps (none: may go negative). */
  readonly min?: number;
  /** Within this range of the rules block, on save and on merge. */
  readonly rule?: RuleRange;
  /** One of the rules block's allowed values (food: the food die sizes). */
  readonly allowed?: "food";
  /** Held at most at this key's value; 0 or none is no max yet. */
  readonly cappedBy?: "maxHp" | "maxArcana";
}

/** The bounds of each entry of a per-key map. */
export interface EntryBounds {
  readonly min: number;
  readonly max?: number;
  /** Also held at the entry's own cap (a potion's, MergeBounds.entries): a count above it may stay or fall, never rise. */
  readonly cap?: "potion";
}

/** A count of items held to a number of the rules block. */
export type MaxItems = "weaponSlots";

interface CommonPolicy {
  readonly writer: Exclude<KeyWriter, "endpoint">;
  /** The lock step that holds the key: a save of the owner leaves it out while that step is locked. */
  readonly lock?: LockStep;
  readonly groups?: readonly MergeGroup[];
}

export type KeyPolicy =
  | { readonly writer: "endpoint" }
  | (CommonPolicy & { readonly merge: "number"; readonly bounds: NumberBounds })
  | (CommonPolicy & { readonly merge: "perKey"; readonly entry: EntryBounds })
  | (CommonPolicy & { readonly merge: "whole"; readonly maxItems?: MaxItems });

/**
 * The groups of keys a single change spans. Archiving moves a quest item from
 * one list to the other, and a transform (or Revert) writes its state with the
 * HP, max HP and weapons it swaps. Equipping from the pack and taking a piece
 * off move a thing between the pack and a slot. A new race or class
 * puts on its starting gear and takes the old back from the slots and
 * the pack: a choice saved without its gear (a stale tab) would leave the old
 * set worn under the new class. A group with `when` applies only to a patch
 * that holds that key: a plain HP edit still merges as a number.
 */
export const MERGE_GROUPS = {
  questLists: {},
  transform: { when: "transformState" },
  pack: { when: "inventory" },
  newClass: { when: "class" },
  newRace: { when: "race" },
} as const satisfies Record<MergeGroup, { readonly when?: keyof CharacterData }>;

export const CHARACTER_KEY_POLICY = {
  race: { writer: "sheet", merge: "whole", lock: "raceClass", groups: ["newClass", "newRace"] },
  class: { writer: "sheet", merge: "whole", lock: "raceClass", groups: ["newClass", "newRace"] },
  religion: { writer: "sheet", merge: "whole", lock: "raceClass" },
  background: { writer: "sheet", merge: "whole" },
  // The avatar route only uploads; the sheet saves the URL.
  avatarSeed: { writer: "sheet", merge: "whole" },
  avatarImage: { writer: "sheet", merge: "whole" },

  // The locks follow the sheet's steps: skills are edited in the
  // attributes step, so the attributes lock holds them. No max (rule 11): XP
  // raises them past the creation cap. spendXp and the DM also write them.
  attributes: { writer: "sheet", merge: "perKey", entry: { min: 0 }, lock: "attributes" },
  skills: { writer: "sheet", merge: "perKey", entry: { min: 0 }, lock: "attributes" },

  hp: { writer: "sheet", merge: "number", bounds: { min: 0, cappedBy: "maxHp" }, groups: ["transform"] },
  maxHp: { writer: "sheet", merge: "number", bounds: { min: 0 }, groups: ["transform"] },
  arcana: { writer: "sheet", merge: "number", bounds: { min: 0, cappedBy: "maxArcana" } },
  maxArcana: { writer: "sheet", merge: "number", bounds: { min: 0 } },
  // The rules check (ruleViolation) names the first value outside its range
  // in this order: willpower, bleed, weakened, worthiness, the coins.
  willpower: { writer: "sheet", merge: "number", bounds: { min: 0, rule: "willpower" } },
  bleed: { writer: "sheet", merge: "number", bounds: { min: 0, rule: "bleed" } },
  weakened: { writer: "sheet", merge: "number", bounds: { min: 0, rule: "weakened" } },
  // Deprecated v1 maxima: nothing reads them (the caps are rules.willpower.max
  // and rules.weakened.max), and no save or endpoint writes them. The schema
  // keeps them only so an old row still reads.
  maxWillpower: { writer: "endpoint" },
  maxWeakened: { writer: "endpoint" },
  // May go negative: no static min, the rules' range holds it.
  worthiness: { writer: "dmInCampaign", merge: "number", bounds: { rule: "worthiness" } },
  // The DM endpoints count on the stored value and check it against the live
  // game data: the Void step (dmSetVoidCorruption), the steal try (the steal
  // endpoint, a long rest, the DM) and the long rest release.
  voidCorruption: { writer: "endpoint" },
  stealing: { writer: "endpoint" },
  longRestReleasedIn: { writer: "endpoint" },
  // The starting gold a change of race or class still owes (goldForNewChoice):
  // only updateCharacter writes it, with the gold that change sets.
  startingGoldOwed: { writer: "endpoint" },
  // The rules' coin cap holds for each coin. The shop also writes them.
  gold: { writer: "sheet", merge: "number", bounds: { min: 0, rule: "coin" } },
  silver: { writer: "sheet", merge: "number", bounds: { min: 0, rule: "coin" } },
  copper: { writer: "sheet", merge: "number", bounds: { min: 0, rule: "coin" } },
  food: { writer: "sheet", merge: "number", bounds: { min: 0, allowed: "food" } },

  spells: { writer: "sheet", merge: "whole", lock: "abilities" },
  // An equipped copy's bonuses are the DM equipment's (keepBackedBonuses).
  equippedWeapons: { writer: "sheet", merge: "whole", maxItems: "weaponSlots", groups: ["transform", "pack", "newClass", "newRace"] },
  equippedArmor: { writer: "sheet", merge: "whole", groups: ["pack", "newClass", "newRace"] },
  equippedShield: { writer: "sheet", merge: "whole", groups: ["pack", "newClass", "newRace"] },
  // Checked against the DM equipment held and the limit per sort (checkWornItems).
  wornItems: { writer: "sheet", merge: "whole" },

  questItems: { writer: "dmHeld", merge: "whole", groups: ["questLists"] },
  questItemsArchived: { writer: "dmHeld", merge: "whole", groups: ["questLists"] },
  // DM equipment feeds bonus-calc: a self-written entry would be a free stat bonus.
  dmEquipment: { writer: "dm", merge: "whole" },
  // Shop, give and steal also write it.
  inventory: { writer: "sheet", merge: "whole", groups: ["pack", "newClass", "newRace"] },
  // Merged per potion, so a purchase or another tab's drink of another potion
  // is kept. Shop, give, the Use button (usePotion) and race-class also write
  // them; a count rising above its potion's cap, or of a potion the stored
  // class does not have, is refused, and a merged one stops at the cap.
  // In a campaign only the DM sets the counts with a save; a new race or class
  // still sets its starting counts while that step is open (updateCharacter).
  potions: { writer: "dmInCampaign", merge: "perKey", entry: { min: 0, max: POTION_COUNT_MAX, cap: "potion" } },
  relationships: { writer: "sheet", merge: "whole" },
  transformState: { writer: "sheet", merge: "whole", groups: ["transform", "newClass", "newRace"] },
} as const satisfies Record<keyof CharacterData, KeyPolicy>;

type Policy = typeof CHARACTER_KEY_POLICY;
type DataKey = keyof Policy;

/** The policy's keys, in the policy's order. */
const POLICY_KEYS: readonly DataKey[] = policyKeys(CHARACTER_KEY_POLICY);

function policyKeys(policy: Record<DataKey, KeyPolicy>): DataKey[] {
  // Object.keys widens to string; the object is typed by its keys above.
  return Object.keys(policy) as DataKey[];
}

const policyOf = (key: DataKey): KeyPolicy => CHARACTER_KEY_POLICY[key];

/** The keys a writer writes. */
export type KeysWrittenBy<W extends KeyWriter> = { [K in DataKey]: Policy[K]["writer"] extends W ? K : never }[DataKey];

function keysWrittenBy<W extends KeyWriter>(...writers: readonly W[]): readonly KeysWrittenBy<W>[] {
  const writes = (key: DataKey): key is KeysWrittenBy<W> => writers.some((w) => w === policyOf(key).writer);
  return POLICY_KEYS.filter(writes);
}

/** Keys only the campaign's DM writes: a player save that carries them is ignored. */
export const DM_OWNED_KEYS = keysWrittenBy("dm");

/** Keys no save of the sheet writes, the DM's included: only their DM endpoint does (the deprecated v1 maxima have none). */
export const DM_ENDPOINT_KEYS = keysWrittenBy("endpoint");

/** Keys the DM hands out: the player only moves an entry between them (keepHeldQuestItems). */
export const DM_HELD_KEYS = keysWrittenBy("dmHeld");

/** Keys only the DM changes in a campaign; outside one the owner does. */
export const DM_IN_CAMPAIGN_KEYS = keysWrittenBy("dmInCampaign");

/** Keys a new sheet never takes from its creator: only the DM or an endpoint gives them. */
export const NOT_ON_A_NEW_SHEET = keysWrittenBy("dm", "dmHeld", "endpoint");

type NumberKey = { [K in DataKey]: Policy[K] extends { merge: "number" } ? K : never }[DataKey];
export type PerKeyMap = { [K in DataKey]: Policy[K] extends { merge: "perKey" } ? K : never }[DataKey];

const mergeOf = (key: DataKey): "number" | "perKey" | "whole" | undefined => {
  const policy = policyOf(key);
  return "merge" in policy ? policy.merge : undefined;
};
const isNumberKey = (key: DataKey): key is NumberKey => mergeOf(key) === "number";
const isPerKeyMap = (key: DataKey): key is PerKeyMap => mergeOf(key) === "perKey";

/** The number keys, each with its bounds. */
export const NUMBER_BOUNDS: readonly (readonly [NumberKey, NumberBounds])[] = POLICY_KEYS.filter(isNumberKey).map(
  (key) => [key, CHARACTER_KEY_POLICY[key].bounds] as const,
);

/** Maps merged per entry: attributes and skills (sent with only the stats changed) and potions. */
export const PER_KEY_MAPS: readonly PerKeyMap[] = POLICY_KEYS.filter(isPerKeyMap);

/** The bounds of each per-key map's entries. */
export const ENTRY_BOUNDS: Readonly<Record<string, EntryBounds>> = Object.fromEntries(
  PER_KEY_MAPS.map((key) => [key, CHARACTER_KEY_POLICY[key].entry]),
);

/** The least each number key keeps when merged (none: may go negative). */
export const NUMBER_MIN: Readonly<Record<string, number>> = Object.fromEntries(
  NUMBER_BOUNDS.map(([key, bounds]) => [key, bounds.min ?? Number.NEGATIVE_INFINITY]),
);

/** A value with its max beside it in the data: the sheet holds it at that max, and so does a merge. */
export const CAPPED_BY: Readonly<Record<string, string>> = Object.fromEntries(
  NUMBER_BOUNDS.flatMap(([key, bounds]) => (bounds.cappedBy ? [[key, bounds.cappedBy]] : [])),
);

/** Lists with a count held to a number of the rules block. */
export const MAX_ITEMS: readonly (readonly [DataKey, MaxItems])[] = POLICY_KEYS.flatMap((key) => {
  const policy = policyOf(key);
  return "merge" in policy && policy.merge === "whole" && policy.maxItems ? [[key, policy.maxItems] as const] : [];
});

const groupsOf = (key: DataKey): readonly MergeGroup[] => {
  const policy = policyOf(key);
  return "groups" in policy && policy.groups ? policy.groups : [];
};

/**
 * The keys of each merge group, in MERGE_GROUPS' order. The group's `when`
 * key comes first and the rest in the policy's order, so a conflict
 * reports the keys in the order the save path always has.
 */
export const KEPT_TOGETHER: readonly { readonly keys: readonly DataKey[]; readonly when?: DataKey }[] = Object.entries(MERGE_GROUPS).map(
  ([group, spec]: [string, { readonly when?: DataKey }]) => {
    const when = spec.when;
    const keys = POLICY_KEYS.filter((key) => groupsOf(key).some((g) => g === group));
    return when === undefined ? { keys } : { keys: [when, ...keys.filter((key) => key !== when)], when };
  },
);

/** The keys a lock step holds. */
export function keysLockedBy(step: LockStep): readonly DataKey[] {
  return POLICY_KEYS.filter((key) => {
    const policy = policyOf(key);
    return "lock" in policy && policy.lock === step;
  });
}
