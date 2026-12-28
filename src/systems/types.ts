// ─── Game System Definition - types ─────────────────────
//
// A "system" is a swappable bundle of rules-data + (later)
// theme + seed content that turns this platform into ONE
// specific tabletop RPG. Aedelore is one such system; the
// `example` system is a minimal generic starter.
//
// PoC scope: only `races` is config-driven so far. Classes,
// religions, items, spells, attributes, rules text and theme
// follow in later phases and get added to `GameSystem` here.

import type { AvatarStyle } from "@/lib/avatar/styles";
import type { BookEditions } from "@/lib/schemas/system-data";
import type { GameTexts } from "@/lib/i18n/game-texts";
import type { CatalogSize, ShopTier } from "@/lib/schemas/shop";

export interface StartingEquipment {
  readonly weapon: string;
  readonly food: string;
  readonly gold: number;
  readonly worthiness: number;
  readonly hp: number;
}

/** One stat bonus of a race, class or religion: a stat and a whole number ("+2 Strength"). */
export interface StatBonus {
  readonly stat: string;
  readonly value: number;
}

/** The structured form of an entry's bonuses: the stat bonuses, and lines of free text next to them. */
export interface StructuredBonuses {
  readonly bonuses: readonly StatBonus[];
  readonly notes: readonly string[];
}

/**
 * The bonuses of a race, class or religion: text lines ("+2 Strength",
 * "Starting Gold: 10"), or the structured form an entry gets when it is
 * edited in /system-admin. Read both through readBonuses
 * (lib/domain/rule-bonuses.ts).
 */
export type BonusList = readonly string[] | StructuredBonuses;

export interface RaceData {
  readonly name: string;
  /** Optional localized display labels; without one the name shows. */
  readonly labelSv?: string;
  readonly labelEn?: string;
  readonly bonuses: BonusList;
  readonly startingEquipment: StartingEquipment;
}

export interface RacesDefinition {
  /** Ordered list of race names (drives selection UIs). */
  readonly names: readonly string[];
  /** Race name → full race data. */
  readonly data: Readonly<Record<string, RaceData>>;
}

export type ArmorSlot = "head" | "chest" | "shoulders" | "legs";
/** How a class pays for abilities; the single list lives here. */
export const ABILITY_TYPES = ["weakened", "arcana"] as const;
export type AbilityType = (typeof ABILITY_TYPES)[number];

export interface ClassData {
  readonly name: string;
  /** Optional localized display labels; without one the name shows. */
  readonly labelSv?: string;
  readonly labelEn?: string;
  readonly bonuses: BonusList;
  readonly startingEquipment: {
    readonly armor: Partial<Record<ArmorSlot, string>>;
    readonly shield?: string;
    readonly weapon: string;
    readonly gold: number;
    readonly worthiness: number;
    readonly abilities?: number;
    readonly hpBonus: number;
    readonly spells?: number;
    readonly food?: string;
    readonly ammo?: string;
  };
  readonly abilityType: AbilityType;
  readonly arcanaMax: number;
  readonly arcanaStart: number;
  readonly spellSlots: number;
  /**
   * Retired: kept for the characters that have it, never offered for a
   * new choice (CHOOSABLE_CLASS_NAMES, isRetiredClass).
   */
  readonly retired?: boolean;
}

export interface ClassesDefinition {
  readonly names: readonly string[];
  readonly data: Readonly<Record<string, ClassData>>;
}

export interface ReligionData {
  readonly name: string;
  /** Optional localized display labels; without one the name shows. */
  readonly labelSv?: string;
  readonly labelEn?: string;
  readonly deity: string;
  readonly description: string;
  readonly bonuses: BonusList;
  /** Retired: kept for the characters that follow it, never offered for a new choice. */
  readonly retired?: boolean;
}

export interface ReligionsDefinition {
  readonly names: readonly string[];
  readonly data: Readonly<Record<string, ReligionData>>;
}

export interface WeaponData {
  readonly name: string;
  readonly type: string;
  readonly subtype: string;
  readonly ability: string;
  readonly bonus: string;
  readonly damage: string;
  readonly range: string;
  readonly break: number;
  /** What it costs to buy ("10 gp"); the wiki's weapon tables show it. */
  readonly cost?: string;
  /** The least shop it is sold in; without it a large one. */
  readonly shop?: ShopTier;
}

export interface AmmunitionData {
  readonly name: string;
  readonly cost: string;
  readonly shop?: ShopTier;
}

export interface WeaponsDefinition {
  readonly weapons: readonly WeaponData[];
  readonly ammunition: readonly AmmunitionData[];
  /** Ordered weapon `type` values used to group the equipment dropdowns. */
  readonly categories: readonly string[];
  /** Weapon `subtype` taxonomy (editor reference list). */
  readonly subtypes: readonly string[];
  /** Attributes a weapon's ATK can key off (editor reference list). */
  readonly abilities: readonly string[];
  /** The labels of a category or subtype in the reader's language (the wiki tables); without one the name shows. */
  readonly typeLabels?: Readonly<Record<string, BodyPartLabels>>;
}

export interface ArmorData {
  readonly name: string;
  readonly bodypart: string;
  readonly type: string;
  readonly hp: number;
  readonly ac: number;
  readonly disadvantage: string | null;
  /** What it costs to buy ("5 sp"); the wiki's armor tables show it. */
  readonly cost?: string;
  readonly shop?: ShopTier;
}

export interface ShieldData {
  readonly name: string;
  readonly hp: number;
  readonly ac: number;
  readonly damage: string;
  readonly disadvantage: string | null;
  /** What it costs to buy; the wiki's shield table shows it. */
  readonly cost?: string;
  readonly shop?: ShopTier;
}

/** A sort of misc equipment a character can wear, and how many at once. */
export interface WearSlotData {
  readonly name: string;
  readonly labelSv?: string;
  readonly labelEn?: string;
  readonly limit: number;
}

/** The labels of a body part in the reader's language; without one the name shows. */
export interface BodyPartLabels {
  readonly labelSv?: string;
  readonly labelEn?: string;
}

export interface ArmorDefinition {
  readonly armor: readonly ArmorData[];
  readonly shields: readonly ShieldData[];
  readonly baseAc: number;
  readonly bodyParts: readonly string[];
  /**
   * A body part's labels, keyed by the name in `bodyParts`. Left out in a row
   * from before the field, where the bundled seed's are read.
   */
  readonly bodyPartLabels?: Readonly<Record<string, BodyPartLabels>>;
  /** Armor weight classes (editor reference list). */
  readonly weights: readonly string[];
  /** A weight class's labels in the reader's language (the wiki tables); without one the name shows. */
  readonly weightLabels?: Readonly<Record<string, BodyPartLabels>>;
  /**
   * Sorts of misc equipment (necklace, ring, trinket ...) with the number a
   * character can wear at once. A misc item without a sort counts as the last.
   */
  readonly wearSlots?: readonly WearSlotData[];
}

export interface SpellData {
  readonly name: string;
  readonly check: string | null;
  readonly damage: string;
  readonly arcana: number | null;
  readonly weakened: number | null;
  readonly desc: string;
  readonly gain: number | null;
  readonly dc: number | null;
}

export type SpellsDefinition = Readonly<Record<string, readonly SpellData[]>>;

export interface TransformAttack {
  readonly name: string;
  readonly atk: string;
  readonly damage: string;
  readonly range: string;
}

export interface TransformForm {
  readonly name: string;
  readonly icon: string;
  readonly type: "replace";
  readonly attributes: Readonly<Record<string, number>>;
  readonly skills: Readonly<Record<string, number>>;
  readonly hp: number;
  readonly block: number;
  readonly attack: TransformAttack;
}

export interface TransformDefinition {
  readonly name: string;
  readonly triggerSpell: string;
  readonly maxCharges: number;
  readonly resetOn: "rest";
  readonly disableArcana: boolean;
  readonly forms: Readonly<Record<string, TransformForm>>;
}

export type TransformsDefinition = Readonly<Record<string, TransformDefinition>>;

export interface AttributeData {
  readonly name: string;
  /** Localized display labels; the code has no dict for attributes, so without them the name shows. */
  readonly labelSv?: string;
  readonly labelEn?: string;
  /** Short form for narrow columns ("FoW"); without it the first three letters. */
  readonly abbr?: string;
  readonly description: string;
  readonly minValue?: number;
  readonly maxValue?: number;
  readonly skills: readonly string[];
}

export interface SkillData {
  readonly name: string;
  /** Localized display labels; the code has no dict for skills, so without them the name shows. */
  readonly labelSv?: string;
  readonly labelEn?: string;
  /** Short form armor disadvantages use ("-1 Stl"); without it the name itself. */
  readonly abbr?: string;
  readonly attribute: string;
  readonly description: string;
}

export interface AttributesDefinition {
  readonly attributeNames: readonly string[];
  readonly attributes: Readonly<Record<string, AttributeData>>;
  readonly skillNames: readonly string[];
  readonly skills: Readonly<Record<string, SkillData>>;
  readonly freePointsTotal: number;
  readonly maxPointsPerField: number;
  readonly maxThirdEye?: number;
  /** XP cost to raise one attribute/skill point after creation. */
  readonly xpPerPoint: number;
}

export interface ThemeConfig {
  /** Brand / app name (page title, headers). */
  readonly name: string;
  /** Metadata description. */
  readonly description: string;
  readonly tagline?: string;
  /** Primary accent color (CSS --color-accent-gold). */
  readonly accentColor: string;
  /** Dimmed accent (CSS --color-accent-gold-dim). */
  readonly accentColorDim: string;
  /** Display font family name (wired via next/font at build time). */
  readonly displayFont: string;
  /**
   * DiceBear style for generated avatars, one of AVATAR_STYLES
   * (src/lib/avatar/styles.ts). Checked when it is saved; a stored name that
   * is no longer known is drawn in the default style.
   */
  readonly avatarStyle: AvatarStyle;
  readonly hero?: {
    readonly image?: string;
    readonly eyebrow?: string;
  };
}

// ─── Landing (marketing) page ────────────────────────────
// The public "/" splash. All copy + structure is data so a new operator
// re-skins the front door from the DB editor without touching page.tsx.

// A field with an "Sv" twin is shown in Swedish mode when the twin is filled in
// (localizeLanding, lib/landing/localize.ts); without one the base text is.

export interface LandingLink {
  readonly label: string;
  readonly labelSv?: string;
  readonly href: string;
}

export interface LandingNavItem {
  readonly href: string;
  readonly label: string;
  readonly labelSv?: string;
  /** Not shown any more; kept so the previous version can read the row. */
  readonly icon?: string;
}

export interface LandingVerse {
  readonly num: string;
  readonly text: string;
}

export interface LandingRaceCard {
  readonly name: string;
  readonly nameSv?: string;
  readonly desc: string;
  readonly descSv?: string;
}

export interface LandingClassCard {
  readonly name: string;
  readonly nameSv?: string;
  readonly slug: string;
  readonly desc: string;
  readonly descSv?: string;
}

/** A way into the game or the world: a title, a line and where it leads. */
export interface LandingWay {
  readonly title: string;
  readonly titleSv?: string;
  readonly text: string;
  readonly textSv?: string;
  readonly href: string;
}

export interface LandingConfig {
  /** Single-letter brand mark. */
  readonly brandLetter: string;
  readonly footer: string;
  readonly footerSv?: string;
  readonly sideNav: readonly LandingNavItem[];
  readonly hero: {
    readonly ctaPrimary: LandingLink;
    readonly ctaSecondary: LandingLink;
    readonly scrollHint: string;
    /** The art's address; without one the theme's hero image. */
    readonly image?: string;
    /** A standing version of the art for phones. */
    readonly imageMobile?: string;
    /** The line over the name; without one the theme's eyebrow. */
    readonly overline?: string;
    readonly overlineSv?: string;
    /** The line under the art; without one the theme's tagline. */
    readonly line?: string;
    readonly lineSv?: string;
    /** What the game is, in a sentence or three, under the line. */
    readonly intro?: string;
    readonly introSv?: string;
  };
  /** The page's title and description for search engines; without it the theme's name and description. */
  readonly seo?: {
    readonly title: string;
    readonly titleSv?: string;
    readonly description: string;
    readonly descriptionSv?: string;
  };
  /** A few lines that make the visitor curious, with a closing line. */
  readonly questions?: {
    readonly text: string;
    readonly textSv?: string;
    readonly closing: string;
    readonly closingSv?: string;
  };
  /** The world map across the page, with a link to it. */
  readonly map?: LandingLink & { readonly image: string };
  readonly ways?: readonly LandingWay[];
  /** The world as a book to download (GET /api/book). */
  readonly book?: {
    readonly heading: string;
    readonly headingSv?: string;
    readonly text: string;
    readonly textSv?: string;
    /** The download button's text. */
    readonly label: string;
    readonly labelSv?: string;
    /** The link to the book in the other language, shown when there is a `fileSv`. */
    readonly other?: string;
    readonly otherSv?: string;
    /** The cover's address. */
    readonly cover: string;
    readonly coverSv?: string;
    /** The file's name under uploads/book/; `fileSv` is the Swedish book. */
    readonly file: string;
    readonly fileSv?: string;
    /** Who wrote it, on the book page. */
    readonly author?: string;
    /**
     * The book in each language it exists in. With them the landing's
     * button, cover and other-language links and the book page come from here,
     * and `label`, `other`, `cover` and `file` with their Sv twins are what the
     * previous code version reads.
     */
    readonly editions?: BookEditions;
  };
  readonly world: {
    readonly chapter: string;
    readonly heading: string;
    readonly verses: readonly LandingVerse[];
  };
  /** Full-bleed cinematic band between the World and Ages chapters; a chapter without verses and a band without an image are not shown. */
  readonly cinematic: {
    /** Filename under the theme art path. */
    readonly image: string;
    readonly quote: string;
    readonly label: string;
  };
  readonly ages: {
    readonly chapter: string;
    readonly heading: string;
    readonly verses: readonly LandingVerse[];
  };
  readonly races: {
    readonly chapter: string;
    readonly heading: string;
    readonly headingSv?: string;
    /** Wiki book slug the cards link into. */
    readonly wikiBook: string;
    readonly items: readonly LandingRaceCard[];
  };
  readonly classes: {
    readonly chapter: string;
    readonly heading: string;
    readonly headingSv?: string;
    readonly wikiBook: string;
    readonly items: readonly LandingClassCard[];
  };
}

// User-selectable colour palettes (the per-user theme picker in Settings). The
// operator defines the available palettes for their instance; each user picks
// one. Distinct from ThemeConfig (the system brand accent).
export interface PaletteConfig {
  readonly label: string;
  readonly description: string;
  /** Shown in Swedish mode, falls back to `description`. */
  readonly descriptionSv?: string;
  /** CSS custom-property values, keyed without the `--color-` prefix. */
  readonly colors: Readonly<Record<string, string>>;
}

export type PalettesDefinition = Readonly<Record<string, PaletteConfig>>;

// Void corruption: a meter on the character sheet, one step per stage. Step 0
// is untouched; step n is stages[n - 1]. Every stage makes the character
// stronger (a boon, stat bonuses and a Void ability) and has a price in the story, and at a
// stage with `gmTakesOver` the DM takes the character over. The English text is the base, the Swedish one is shown in Swedish mode
// and falls back to it. An empty list turns the meter off.
export interface VoidStageData {
  /** Stable English name, shown when a label is missing. */
  readonly name: string;
  readonly labelSv?: string;
  readonly labelEn?: string;
  /** What the stage is, in the world (from the lore). */
  readonly description: string;
  readonly descriptionSv?: string;
  /** What the stage adds to the character, as text. */
  readonly boon: string;
  readonly boonSv?: string;
  /**
   * The stat bonuses the stage gives, in the race bonus format ("+2 Insight"),
   * counted into the character's attributes and skills automatically
   * (lib/domain/bonus-calc.ts). Cumulative: at step n the character has the
   * bonuses of stages 1 to n. Left out: none.
   */
  readonly bonuses?: readonly string[];
  readonly abilityName: string;
  readonly abilityNameSv?: string;
  /** The Void ability the stage gives, in the game's terms. */
  readonly ability: string;
  readonly abilitySv?: string;
  /** What the stage costs, in the story (signs, temptation, the DM's takeover). */
  readonly price: string;
  readonly priceSv?: string;
  /** From this stage on the DM plays the character. */
  readonly gmTakesOver?: boolean;
}

export interface VoidCorruptionDefinition {
  readonly stages: readonly VoidStageData[];
}

// The rules block: the bounds and starting values of the
// character values the sheet keeps, as game data. Character writes are
// refused outside them (src/lib/domain/rules.ts); reading stays tolerant, so
// a stored value outside a bound still shows.
export interface RulesDefinition {
  readonly willpower: {
    readonly min: number;
    readonly max: number;
    /** What a new character starts with. */
    readonly start: number;
    /** What a long rest gives back. */
    readonly longRestGain: number;
  };
  readonly bleed: { readonly max: number };
  readonly weakened: { readonly max: number };
  readonly worthiness: { readonly min: number; readonly max: number };
  /** The most of each coin a character holds: gold, silver and copper alike. */
  readonly gold: { readonly max: number };
  /**
   * Food is the size of the food die: one of these values, 0 being "not set".
   * A new character starts with the larger of its race's and class's die.
   */
  readonly food: { readonly values: readonly number[] };
  /** How many weapons a character carries at once. */
  readonly weaponSlots: number;
  /** How high spending XP may raise one attribute or skill (the DM's changes have no cap). */
  readonly maxPointsPerFieldViaXp: number;
  /** The rests; without it the sheet has no rest buttons. */
  readonly rest?: RestRules;
  /** Without it the sheet has no steal button. */
  readonly steal?: StealRules;
  /** Without it no shop opens. */
  readonly shop?: ShopRules;
}

/**
 * The DM's shop: the coins' rates, how Worthiness changes a price
 * (discountPercent cheaper from discountFrom, surchargePercent dearer below
 * surchargeBelow), what share of the price a repair costs, and what share
 * the shop pays when it buys an item back.
 */
export interface ShopRules {
  readonly silverPerGold: number;
  readonly copperPerSilver: number;
  readonly discountFrom: number;
  readonly discountPercent: number;
  readonly surchargeBelow: number;
  readonly surchargePercent: number;
  /**
   * What a repair of a fully broken item costs, in percent of its price
   * (less for less HP lost). Without it, the whole price: rules saved before
   * the field (or by the previous release) keep the old repair price.
   */
  readonly repairPercent?: number;
  /**
   * What the shop pays for an item in full condition, in percent of its
   * price: less for damaged armor and shields. Without it,
   * DEFAULT_SELL_PERCENT (lib/domain/shop.ts).
   */
  readonly sellPercent?: number;
  /**
   * The living shop of a small, medium or large size: each visit rolls its
   * stock. Every key is optional, each with a DEFAULT_ value in
   * lib/domain/shop.ts, so rules saved before them keep working.
   * priceSpreadPercent: each item's price varies by up to this many percent
   * either way. share: the percent of the size's weapons, armor and shields
   * on the shelf. stock and potionStock: how many of each (potions and
   * ammunition use potionStock). dealPercent: the day's find's discount.
   */
  readonly priceSpreadPercent?: number;
  readonly share?: ShopSizeNumbers;
  readonly stock?: ShopSizeRanges;
  readonly potionStock?: ShopSizeRanges;
  readonly dealPercent?: ShopRange;
  readonly haggle?: ShopHaggleRules;
  /** The merchants a visit picks from: one whose sizes hold the shop's size. Empty or left out: no merchant. */
  readonly merchants?: readonly ShopMerchantData[];
}

/** A whole-number range, both ends included. */
export interface ShopRange {
  readonly min?: number;
  readonly max?: number;
}

/** A number per catalog size; a size left out reads its default. */
export interface ShopSizeNumbers {
  readonly small?: number;
  readonly medium?: number;
  readonly large?: number;
}

/** A range per catalog size; a size left out reads its default. */
export interface ShopSizeRanges {
  readonly small?: ShopRange;
  readonly medium?: ShopRange;
  readonly large?: ShopRange;
}

/**
 * Haggling in the shop: 1D20 + the sheet's total of `skill` against a DC
 * the player never sees, counted as a theft's roll (a natural 20 always
 * succeeds, a natural 1 always fails); success makes
 * the visit's purchases `percent` cheaper, failure `failPercent` dearer.
 */
export interface ShopHaggleRules {
  readonly skill?: string;
  readonly dc?: number;
  readonly percent?: number;
  readonly failPercent?: number;
}

/** A merchant of the shop: a name, a race, the shop sizes they keep, and a line about them in English and Swedish. */
export interface ShopMerchantData {
  readonly id: string;
  readonly name: string;
  readonly race: string;
  readonly sizes: readonly CatalogSize[];
  readonly lineEn: string;
  readonly lineSv: string;
}

/** What one rest gives back. Willpower comes from `willpower.longRestGain` on a long rest. */
export interface RestKindRules {
  /** HP rolled and added, up to the character's max ("1D6"); empty for none. */
  readonly hpDice: string;
  /** HP back to the character's max. */
  readonly hpFull: boolean;
  /** Arcana added, up to the max, for a character that has Arcana. */
  readonly arcanaGain: number;
  /** Arcana back to the max. */
  readonly arcanaFull: boolean;
  /** How far Weakened goes down. */
  readonly weakenedDown: number;
  /** Weakened back to 0. */
  readonly weakenedClear: boolean;
  /** The transform charges (wildshape) refilled. */
  readonly refillTransforms: boolean;
  /** A reminder the sheet's confirmation shows, in English and Swedish. */
  readonly note?: string;
  readonly noteSv?: string;
}

/** The short and the long rest, and whether a bleeding character gets nothing from either. */
export interface RestRules {
  readonly short: RestKindRules;
  readonly long: RestKindRules;
  readonly bleedingBlocks: boolean;
  /** In a campaign a long rest waits for the DM to release it. */
  readonly dmReleasesLong?: boolean;
}

/**
 * Stealing from companions: 1D20 + `skill` (plus the `bonusAttribute`
 * divided by `bonusDivisor`, rounded down, for `bonusClasses`) against
 * `dcBase` + the target's `against`, never below `dcMin`. The values are the
 * sheet's totals. A character needs `minSkill` in `skill` to try. A bag
 * stays open for `bagOpenMinutes` after the roll that opened it.
 */
export interface StealRules {
  readonly skill: string;
  readonly against: string;
  readonly minSkill: number;
  readonly dcBase: number;
  readonly dcMin: number;
  readonly bonusAttribute: string;
  readonly bonusDivisor: number;
  readonly bonusClasses: readonly string[];
  /**
   * How many minutes an opened bag stays open after the roll that opened it;
   * after that the try is spent. Without it, DEFAULT_BAG_OPEN_MINUTES
   * (lib/domain/steal.ts): rules saved before the field keep working.
   */
  readonly bagOpenMinutes?: number;
}

// The potions a character carries, as game data: the sheet's Potions
// section on Sheet I lists them, and a new character starts with their
// starting counts. A character stores only its count per potion id
// (`potions`); a write above a potion's cap is refused (src/lib/domain/potions.ts).
export interface PotionClassStart {
  /** A class name of the classes kind. */
  readonly class: string;
  /** What a new character of that class starts with, instead of `start`. */
  readonly count: number;
}

export interface PotionData {
  /** Stable key a character's count is stored under; never renamed. */
  readonly id: string;
  /** The name in English; labelSv/labelEn are what the reader sees. */
  readonly name: string;
  readonly labelSv?: string;
  readonly labelEn?: string;
  /** What the potion does, in English and Swedish (a Swedish one left empty shows the English). */
  readonly effect: string;
  readonly effectSv?: string;
  /** What every new character starts with. */
  readonly start: number;
  /** Starting counts per class, in place of `start` for that class. */
  readonly classStart?: readonly PotionClassStart[];
  /** Only these classes have the potion; empty or left out: every class. */
  readonly onlyClasses?: readonly string[];
  /** The most a character carries; 0 is no cap. */
  readonly max: number;
  /** What one costs in the DM's shop; without it the potion is not sold. */
  readonly cost?: string;
  readonly shop?: ShopTier;
  /** What the sheet's Use button does besides taking one; without it, or empty, a use only takes one. */
  readonly use?: PotionUse;
}

/**
 * What drinking a potion does, worked out on the server: HP by a roll up to
 * the max (like 1D10; empty for none) and Arcana by a number up to the max
 * (0 for none). The effect text says the rest.
 */
export interface PotionUse {
  readonly hpDice?: string;
  readonly arcana?: number;
}

export interface PotionsDefinition {
  readonly potions: readonly PotionData[];
}

export interface GameSystem {
  /** Stable id, matches the folder name under src/systems/. */
  readonly id: string;
  /** Human-facing name of the system. */
  readonly name: string;
  readonly races: RacesDefinition;
  readonly classes: ClassesDefinition;
  readonly religions: ReligionsDefinition;
  readonly weapons: WeaponsDefinition;
  readonly armor: ArmorDefinition;
  readonly spells: SpellsDefinition;
  readonly transforms: TransformsDefinition;
  readonly attributes: AttributesDefinition;
  readonly theme: ThemeConfig;
  readonly landing: LandingConfig;
  readonly palettes: PalettesDefinition;
  readonly voidCorruption: VoidCorruptionDefinition;
  readonly rules: RulesDefinition;
  readonly potions: PotionsDefinition;
  /**
   * The texts above in the languages after English and Swedish: read
   * from the database beside the kinds; the bundled seeds have none.
   */
  readonly texts?: GameTexts;
}

/**
 * What every page's client components read of the system: the theme and the
 * palettes, and the texts in the reader's language. The root layout sends
 * only this (SystemProvider).
 */
export type PublicSystem = Pick<GameSystem, "id" | "name" | "theme" | "palettes" | "texts">;

/** The kinds the signed-in app reads in the browser: the (app) layout sends them (AppSystemProvider). */
export type AppKinds = Omit<GameSystem, keyof PublicSystem | "landing">;

/** The system the domain modules read (getSystem): all of it but the landing page, which only the server shows. */
export type ActiveSystem = Omit<GameSystem, "landing">;
