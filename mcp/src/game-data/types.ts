// Game data is fetched live from the app's /api/game-data endpoint.
// Types here describe that JSON shape, not the domain model.
// The domain source of truth is the app (src/lib/domain + system_data DB).
import type { CreaturesData } from "./creatures.js";

export interface GameDataCache {
  weapons: WeaponsData;
  armor: ArmorData;
  shields: ShieldEntry[];
  spells: Record<string, SpellEntry[]>;
  races: NamedDataCollection;
  classes: NamedDataCollection;
  religions: NamedDataCollection;
  attributes: AttributesData;
  /** Stages of the Void corruption meter, in order (empty: the system has none). */
  voidCorruption: { stages: VoidStage[]; texts?: VoidStageTexts };
  /** The bestiary's values; empty when the app does not serve them. */
  creatures: CreaturesData;
  /** The potions a character carries (the app's potions kind); empty when the app serves none. */
  potions: PotionEntry[];
  /** The parts of the rules block the tools read; empty values when the app serves none. */
  rules: RulesSubset;
}

/** One potion, with the fields the tools read (the app's PotionData). */
export interface PotionEntry {
  /** The key a character's count is stored under (data.potions). */
  id: string;
  name: string;
  labelEn?: string;
  /** What it does, in English. */
  effect: string;
  /** Only these classes have it; empty: every class. */
  onlyClasses: string[];
  /** The most a character carries; 0 is no cap. */
  max: number;
  /** What the app's Use works out besides taking one: an HP roll (like 1D10) and Arcana; none when empty. */
  use?: { hpDice: string; arcana: number };
}

/** What the tools read of the rules block: the rests and the steal's bag. */
export interface RulesSubset {
  rest: {
    /** In a campaign a long rest waits for the DM to release it. */
    dmReleasesLong: boolean;
    shortNote: string;
    longNote: string;
  };
  steal: {
    /** Minutes an opened bag stays open; null when the rules do not say. */
    bagOpenMinutes: number | null;
  };
}

/**
 * The fields of a Void corruption stage, in the app's order (voidStage in its
 * lib/schemas/system-data.ts, served as voidStageFields by /api/contracts).
 */
export const VOID_STAGE_FIELDS = [
  "name",
  "labelSv",
  "labelEn",
  "description",
  "descriptionSv",
  "boon",
  "boonSv",
  "bonuses",
  "abilityName",
  "abilityNameSv",
  "ability",
  "abilitySv",
  "price",
  "priceSv",
  "gmTakesOver",
] as const satisfies readonly (keyof VoidStage)[];

/** The stages' texts in the languages they have no fields for: per language, by the English text. */
export type VoidStageTexts = Record<string, Record<string, string>>;

/** One stage of Void corruption (the app's voidCorruption kind); step n is stages[n - 1]. */
export interface VoidStage {
  name: string;
  labelSv?: string;
  labelEn?: string;
  description: string;
  descriptionSv?: string;
  boon: string;
  boonSv?: string;
  /** Stat bonuses ("+2 Insight") the app counts into the stats; step n has those of stages 1 to n. */
  bonuses?: string[];
  abilityName: string;
  abilityNameSv?: string;
  ability: string;
  abilitySv?: string;
  price: string;
  priceSv?: string;
  gmTakesOver?: boolean;
}

interface WeaponsData {
  weapons: WeaponEntry[];
  ammunition: AmmunitionEntry[];
}

export interface WeaponEntry {
  name: string;
  type: string;
  subtype: string;
  ability: string;
  bonus: string;
  damage: string;
  range: string;
  break: number;
}

interface AmmunitionEntry {
  name: string;
  cost: string;
}

/** A sort of worn misc equipment and how many of it count (armor kind's wearSlots). */
export interface WearSlot {
  name: string;
  limit: number;
}

interface ArmorData {
  armor: ArmorEntry[];
  shields: ShieldEntry[];
  baseAc: number;
  bodyParts: string[];
  /** Sorts of misc equipment and how many of each a character can wear. */
  wearSlots?: WearSlot[];
}

export interface ArmorEntry {
  name: string;
  bodypart: string;
  type: string;
  hp: number;
  ac: number;
  disadvantage: string | null;
}

export interface ShieldEntry {
  name: string;
  hp: number;
  ac: number;
  damage: string;
  disadvantage: string | null;
}

export interface SpellEntry {
  name: string;
  check: string;
  damage: string;
  arcana: number | null;
  weakened: number | null;
  desc: string;
  gain: string | null;
  dc: number | null;
}

export interface NamedDataCollection {
  names: string[];
  data: Record<string, Record<string, unknown>>;
}

interface AttributesData {
  attributeNames: string[];
  attributes: Record<string, Record<string, unknown>>;
  skillNames: string[];
  skills: Record<string, Record<string, unknown>>;
  freePointsTotal: number;
  maxPointsPerField: number;
  maxThirdEye: number;
}

export type GameDataType =
  | "weapons"
  | "armor"
  | "shields"
  | "spells"
  | "races"
  | "classes"
  | "religions"
  | "attributes"
  | "void_corruption"
  | "potions";
