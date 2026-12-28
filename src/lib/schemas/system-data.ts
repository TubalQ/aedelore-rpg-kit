import { AVATAR_STYLES } from "@/lib/avatar/styles";
import { ABILITY_TYPES } from "@/systems/types";
import { z } from "zod";
import { apiErrorBody } from "@/lib/api/error-codes";
import { formatStatBonus, isUnsignedBonusLine, parseStatBonus, WORTHINESS_BONUS_STAT } from "@/lib/domain/rule-bonuses";
import type { KindTexts } from "@/lib/i18n/game-texts";
import { positionsChanged } from "@/lib/system-admin/named-rows";
import { tolerantArray, tolerantInt, tolerantStr, tolerantStrNullable } from "./tolerant";
import { POTION_ID_MAX } from "./character";
import { CATALOG_SIZES, SHOP_STOCK_MAX, SHOP_TIERS } from "./shop";
import { parseDice } from "@/lib/domain/dice";
import { DEFAULT_SELL_PERCENT, shopVisitRules } from "@/lib/domain/shop";

// Validation for game-system data edited in /system-admin. Structural schemas
// mirror src/systems/types.ts; crossRefErrors() adds the cross-field checks that
// make edited data "land right" (a bonus that names a real attribute, a starting
// weapon that exists, spells keyed by a real class, ...).

const startingEquipment = z.object({
  weapon: z.string(),
  food: z.string(),
  gold: z.number(),
  worthiness: z.number(),
  hp: z.number(),
});

// Optional per-entry localized labels: the name the reader sees in their
// language, the entry's name without one (set in the editor). Declared on
// every entry schema so z.object doesn't strip them.
const labels = { labelSv: z.string().optional(), labelEn: z.string().optional() };
// The short form of an attribute or skill (narrow columns, and the token
// armor disadvantages use, "-1 Stl"). Data, so that a rename keeps it.
const abbr = { abbr: z.string().max(12).optional() };

// The bonuses of a race, class or religion (BonusList in systems/types.ts):
// the text lines an entry was seeded with ("+2 Strength", "Starting Gold: 10"),
// or the structured form /system-admin saves once the admin edits the entry.
// Both are read through readBonuses (lib/domain/rule-bonuses.ts).
export const statBonus = z.object({ stat: z.string().trim().min(1).max(100), value: z.number().int() });
export const ruleBonuses = z.union([
  z.array(z.string()),
  z.object({ bonuses: z.array(statBonus), notes: z.array(z.string()) }),
]);

const raceData = z.object({
  name: z.string().min(1),
  ...labels,
  bonuses: ruleBonuses,
  startingEquipment,
});

// Every listed name must have its data entry: code indexes data[name] directly
// (e.g. RACES[race].startingEquipment), so a name without data would crash.
const namedDef = <T extends z.ZodTypeAny>(item: T) =>
  z
    .object({ names: z.array(z.string()), data: z.record(z.string(), item) })
    .superRefine((def, ctx) => {
      for (const name of def.names) {
        if (!Object.hasOwn(def.data, name)) {
          ctx.addIssue({ code: "custom", path: ["data", name], message: `"${name}" is listed in names but has no data entry` });
        }
      }
    });

export const races = namedDef(raceData);

const classData = z.object({
  name: z.string().min(1),
  ...labels,
  bonuses: ruleBonuses,
  startingEquipment: z.object({}).passthrough(),
  abilityType: z.enum(ABILITY_TYPES),
  arcanaMax: z.number(),
  arcanaStart: z.number(),
  spellSlots: z.number(),
  // Retired: kept for the characters that have it, not offered for a new choice.
  retired: z.boolean().optional(),
}).refine((c) => c.arcanaMax <= 0 || c.arcanaStart <= c.arcanaMax, { message: "the arcana start is above the arcana max", path: ["arcanaStart"] });
export const classes = namedDef(classData);

const religionData = z.object({
  name: z.string().min(1),
  ...labels,
  deity: z.string(),
  description: z.string(),
  bonuses: ruleBonuses,
  retired: z.boolean().optional(),
});
export const religions = namedDef(religionData);

// The least shop an item is sold in: small, medium, large or never.
// Optional: an item without one is sold in a large shop, and a row from
// before the field validates. Only an item with a price is sold.
// The editor's empty choice ("-") is no tier.
const shopTier = z.preprocess((v) => (v === "" ? undefined : v), z.enum(SHOP_TIERS).optional());

const weaponData = z.object({
  name: z.string().min(1),
  type: z.string(),
  subtype: z.string(),
  ability: z.string(),
  bonus: z.string(),
  damage: z.string(),
  range: z.string(),
  break: z.number(),
  // What it costs ("10 gp"). Optional: a row from before the field validates.
  cost: z.string().optional(),
  shop: shopTier,
});
export const weapons = z.object({
  weapons: z.array(weaponData),
  ammunition: z.array(z.object({ name: z.string(), cost: z.string(), shop: shopTier })),
  // Optional so a weapons row that predates the field still validates; the
  // editor always writes it and deploys backfill it.
  categories: z.array(z.string()).optional(),
  subtypes: z.array(z.string()).optional(),
  abilities: z.array(z.string()).optional(),
  // The labels of a category or subtype in the reader's language, keyed
  // by the name; optional, a row from before the field takes the seed's.
  typeLabels: z.record(z.string(), z.object(labels)).optional(),
}).superRefine((w, ctx) => {
  // The equipment pickers group weapons by category, so a weapon whose
  // type is not a category was in the data but in no picker.
  if (!w.categories?.length) return;
  w.weapons.forEach((weapon, i) => {
    if (!w.categories?.includes(weapon.type)) {
      ctx.addIssue({
        code: "custom",
        path: ["weapons", i, "type"],
        message: `${weapon.name}: type "${weapon.type}" is not one of the weapon categories`,
      });
    }
  });
});

const armorData = z.object({
  name: z.string().min(1),
  bodypart: z.string(),
  type: z.string(),
  hp: z.number(),
  ac: z.number(),
  disadvantage: z.string().nullable(),
  cost: z.string().optional(),
  shop: shopTier,
});
export const armor = z.object({
  armor: z.array(armorData),
  shields: z.array(
    z.object({
      name: z.string(),
      hp: z.number(),
      ac: z.number(),
      damage: z.string(),
      disadvantage: z.string().nullable(),
      cost: z.string().optional(),
      shop: shopTier,
    }),
  ),
  baseAc: z.number(),
  bodyParts: z.array(z.string()),
  // A body part's labels, keyed by the body part (bodyParts stays a list of
  // names, which armor and characters store). Optional so an armor row from
  // before the map still validates; the sheet then reads the seed's.
  bodyPartLabels: z.record(z.string(), z.object(labels)).optional(),
  weights: z.array(z.string()).optional(),
  // A weight class's labels, keyed by the armor's type. Optional like bodyPartLabels.
  weightLabels: z.record(z.string(), z.object(labels)).optional(),
  wearSlots: z
    .array(
      z.object({
        name: z.string().min(1),
        labelSv: z.string().optional(),
        labelEn: z.string().optional(),
        limit: z.number().int().min(0),
      }),
    )
    .optional(),
});

const spellData = z.object({
  name: z.string().min(1),
  check: z.string().nullable(),
  damage: z.string(),
  arcana: z.number().nullable(),
  weakened: z.number().nullable(),
  desc: z.string(),
  gain: z.number().nullable(),
  dc: z.number().nullable(),
});
export const spells = z.record(z.string(), z.array(spellData));

// transforms: accepted structurally (passthrough) for now.
export const transforms = z.record(z.string(), z.object({}).passthrough());

// attributes: attribute + skill DEFINITIONS (add/edit-able in /system-admin via
// the dedicated AttributesEditor) plus the rules scalars. Renaming an existing
// name is NOT supported from the UI (it would need a persisted-data migration).
// Inner objects `.passthrough()` so per-entry i18n labels (Phase C) ride along.
const attributeDef = z
  .object({
    name: z.string().min(1),
    ...labels,
    ...abbr,
    description: z.string(),
    // minValue/maxValue are used nowhere and left the editor.
    // Expand/contract: still accepted and written, so a rolled-back version
    // reads the data; they go in a later release.
    minValue: z.number().int().min(0).optional(),
    maxValue: z.number().int().min(0).optional(),
    skills: z.array(z.string()),
  })
  .passthrough()
  .refine((a) => a.minValue === undefined || a.maxValue === undefined || a.minValue <= a.maxValue, {
    message: "minValue must not be above maxValue",
    path: ["maxValue"],
  });
const skillDef = z
  .object({
    name: z.string().min(1),
    ...labels,
    ...abbr,
    attribute: z.string(),
    description: z.string(),
  })
  .passthrough();
export const attributes = z
  .object({
    attributeNames: z.array(z.string()),
    attributes: z.record(z.string(), attributeDef),
    skillNames: z.array(z.string()),
    skills: z.record(z.string(), skillDef),
    // Whole, bounded numbers. xpPerPoint 0 made every attribute point free.
    freePointsTotal: z.number().int().min(0).max(100),
    maxPointsPerField: z.number().int().min(1).max(20),
    // Used nowhere and no longer in the editor; goes in a later release.
    maxThirdEye: z.number().int().min(0).max(20).optional(),
    xpPerPoint: z.number().int().min(1).max(1000),
  })
  .passthrough();

export const theme = z.object({
  name: z.string().min(1),
  description: z.string(),
  tagline: z.string().optional(),
  accentColor: z.string().min(1),
  accentColorDim: z.string().min(1),
  displayFont: z.string(),
  avatarStyle: z.string(),
  hero: z.object({ image: z.string().optional(), eyebrow: z.string().optional() }).partial().optional(),
});

const sv = z.string().optional();
const landingLink = z.object({ label: z.string(), labelSv: sv, href: z.string() });
const landingVerse = z.object({ num: z.string(), text: z.string() });
/** A PDF directly under uploads/book/: GET /api/book opens no other path. */
export const BookFileSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*\.pdf$/, "a file name ending in .pdf");
/**
 * The book in one language: its PDF and cover, how many pages and
 * megabytes it is, the day the edition was made, a few pages to look at
 * (images, may be none) and the printable character sheet in the language.
 */
export const BookEditionSchema = z.object({
  file: BookFileSchema,
  cover: z.string().min(1),
  pages: z.number().int().positive(),
  sizeMb: z.number().positive(),
  version: z.iso.date(),
  samples: z.array(z.string().min(1)),
  sheet: z.object({ file: BookFileSchema, sizeMb: z.number().positive() }).optional(),
});
export type BookEdition = z.infer<typeof BookEditionSchema>;
/**
 * The book's editions by language; a language without one is offered the
 * English. Any key is accepted, not only the languages this code knows: a row
 * with an edition in a language added later must still parse when the code is
 * rolled back (else the whole landing falls back to the seed). Readers look up
 * only LOCALES (bookFor, otherEditions), and an admin save keeps the others.
 */
export const BookEditionsSchema = z.record(z.string(), BookEditionSchema.optional());
export type BookEditions = z.infer<typeof BookEditionsSchema>;
export const landing = z.object({
  brandLetter: z.string(),
  footer: z.string(),
  footerSv: sv,
  sideNav: z.array(z.object({ href: z.string(), label: z.string(), labelSv: sv, icon: z.string().optional() })),
  hero: z.object({
    ctaPrimary: landingLink,
    ctaSecondary: landingLink,
    scrollHint: z.string(),
    image: z.string().optional(),
    imageMobile: z.string().optional(),
    overline: z.string().optional(),
    overlineSv: sv,
    line: z.string().optional(),
    lineSv: sv,
    intro: z.string().optional(),
    introSv: sv,
  }),
  seo: z.object({ title: z.string(), titleSv: sv, description: z.string(), descriptionSv: sv }).optional(),
  questions: z.object({ text: z.string(), textSv: sv, closing: z.string(), closingSv: sv }).optional(),
  map: landingLink.extend({ image: z.string() }).optional(),
  ways: z.array(z.object({ title: z.string(), titleSv: sv, text: z.string(), textSv: sv, href: z.string() })).optional(),
  book: z
    .object({
      heading: z.string(),
      headingSv: sv,
      text: z.string(),
      textSv: sv,
      label: z.string(),
      labelSv: sv,
      other: z.string().optional(),
      otherSv: sv,
      cover: z.string(),
      coverSv: sv,
      file: BookFileSchema,
      fileSv: BookFileSchema.optional(),
      author: z.string().optional(),
      editions: BookEditionsSchema.optional(),
    })
    .optional(),
  world: z.object({ chapter: z.string(), heading: z.string(), verses: z.array(landingVerse) }),
  cinematic: z.object({ image: z.string(), quote: z.string(), label: z.string() }),
  ages: z.object({ chapter: z.string(), heading: z.string(), verses: z.array(landingVerse) }),
  races: z.object({
    chapter: z.string(),
    heading: z.string(),
    headingSv: sv,
    wikiBook: z.string(),
    items: z.array(z.object({ name: z.string(), nameSv: sv, desc: z.string(), descSv: sv })),
  }),
  classes: z.object({
    chapter: z.string(),
    heading: z.string(),
    headingSv: sv,
    wikiBook: z.string(),
    items: z.array(z.object({ name: z.string(), nameSv: sv, slug: z.string(), desc: z.string(), descSv: sv })),
  }),
});

/**
 * A palette id: the key of a palette below, and what an account saves as its
 * palette (users.preferences). One definition for both, so every palette
 * /system-admin accepts can also be saved on an account.
 */
export const PaletteIdSchema = z.string().min(1).max(64);

// User-selectable colour palettes (per-user theme picker). Record keyed by
// palette id; colours are a free-form map of CSS-var-name → value.
export const palettes = z.record(
  PaletteIdSchema,
  z.object({
    label: z.string(),
    description: z.string(),
    // Shown in Swedish mode; falls back to `description`.
    descriptionSv: z.string().optional(),
    colors: z.record(z.string(), z.string()),
  }),
);

// Void corruption: the stages of the meter on the character sheet, in order.
// The English text is the base, the Swedish one falls back to it (like
// palettes' descriptionSv).
const voidText = z.string().max(2000);
export const voidStage = z.object({
  name: z.string().trim().min(1).max(100),
  labelSv: z.string().max(100).optional(),
  labelEn: z.string().max(100).optional(),
  description: voidText,
  descriptionSv: voidText.optional(),
  boon: voidText,
  boonSv: voidText.optional(),
  // Stat bonuses in the race bonus format ("+2 Insight"), counted into the
  // stats; a stage has the bonuses of every stage up to it.
  bonuses: z.array(z.string().max(100)).max(20).optional(),
  abilityName: z.string().max(100),
  abilityNameSv: z.string().max(100).optional(),
  ability: voidText,
  abilitySv: voidText.optional(),
  price: voidText,
  priceSv: voidText.optional(),
  gmTakesOver: z.boolean().optional(),
});
export const voidCorruption = z.object({
  // A bound for the sheet's meter; the meter itself is as long as the list.
  stages: z.array(voidStage).max(10),
});

// The rules block: bounds and starting values of the sheet's
// character values. Whole numbers within what a sheet can hold; min, max and
// start must agree, and food's values hold 0, which a new sheet has ("not set").
const ruleInt = (min: number, max: number) => z.number().int().min(min).max(max);
// What one rest gives back: HP by a roll or to full, Arcana by a number
// or to full, Weakened down by a number or to 0, and the transform charges
// refilled. Willpower comes from willpower.longRestGain on a long rest.
// An HP roll of a rest or a potion: 1 to 20 dice of 2 to 100 sides, or empty for none.
const hpRoll = z
  .string()
  .trim()
  .max(20)
  .refine((s) => s === "" || ((d) => d !== null && d.count >= 1 && d.count <= 20 && d.sides >= 2 && d.sides <= 100)(parseDice(s)), "a roll like 1D6 (1 to 20 dice of 2 to 100 sides), or empty");
const restKind = z.object({
  hpDice: hpRoll,
  hpFull: z.boolean(),
  arcanaGain: ruleInt(0, 1000),
  arcanaFull: z.boolean(),
  weakenedDown: ruleInt(0, 100),
  weakenedClear: z.boolean(),
  refillTransforms: z.boolean(),
  // A reminder the sheet's confirmation shows ("Needs a safe place").
  note: z.string().max(300).optional(),
  noteSv: z.string().max(300).optional(),
});
// The living shop's parts in the rules' shop block.
const shopRange = (n: z.ZodNumber) => z.object({ min: n.optional(), max: n.optional() });
const shopSizeNumbers = (n: z.ZodNumber) => z.object({ small: n.optional(), medium: n.optional(), large: n.optional() });
const shopSizeRanges = (n: z.ZodNumber) =>
  z.object({ small: shopRange(n).optional(), medium: shopRange(n).optional(), large: shopRange(n).optional() });
/** The most merchants the shop's list holds. */
export const SHOP_MERCHANTS_MAX = 200;
const shopMerchant = z.object({
  id: z.string().max(100).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "lower-case id like jane-trader"),
  name: z.string().trim().min(1).max(100),
  race: z.string().trim().max(100),
  sizes: z.array(z.enum(CATALOG_SIZES)).min(1).max(CATALOG_SIZES.length),
  lineEn: z.string().trim().max(300),
  lineSv: z.string().trim().max(300),
});
export const rules = z
  .object({
    willpower: z.object({
      min: ruleInt(0, 100),
      max: ruleInt(0, 100),
      start: ruleInt(0, 100),
      longRestGain: ruleInt(0, 100),
    }),
    bleed: z.object({ max: ruleInt(0, 100) }),
    weakened: z.object({ max: ruleInt(0, 100) }),
    worthiness: z.object({ min: ruleInt(-1000, 1000), max: ruleInt(-1000, 1000) }),
    gold: z.object({ max: ruleInt(0, 1_000_000_000) }),
    food: z.object({ values: z.array(ruleInt(0, 1000)).min(1).max(20) }),
    weaponSlots: ruleInt(0, 20),
    maxPointsPerFieldViaXp: ruleInt(1, 100),
    // Without it the sheet has no rest buttons (a game that has not set them).
    // dmReleasesLong: in a campaign a long rest waits for the DM to
    // release it; optional, so a row saved before it reads as "no".
    rest: z.object({ short: restKind, long: restKind, bleedingBlocks: z.boolean(), dmReleasesLong: z.boolean().optional() }).optional(),
    // Stealing from companions. Without it the sheet has no steal
    // button. The names are the game's skill and attribute names. An opened
    // bag stays open for bagOpenMinutes (1 to 120; optional, and without it
    // DEFAULT_BAG_OPEN_MINUTES, so a row saved before the field keeps working).
    steal: z
      .object({
        skill: z.string().trim().min(1).max(100),
        against: z.string().trim().min(1).max(100),
        minSkill: ruleInt(0, 100),
        dcBase: ruleInt(0, 100),
        dcMin: ruleInt(0, 100),
        bonusAttribute: z.string().trim().max(100),
        bonusDivisor: ruleInt(1, 100),
        bonusClasses: z.array(z.string().trim().min(1).max(100)).max(50),
        bagOpenMinutes: ruleInt(1, 120).optional(),
      })
      .optional(),
    // The DM's shop. Without it no shop opens. The coins' rates (one
    // gold is silverPerGold silver, one silver copperPerSilver copper), and
    // Worthiness's change of a price: discountPercent cheaper from
    // discountFrom, surchargePercent dearer below surchargeBelow. A repair of
    // a fully broken item costs repairPercent of its price (1 to 100, where
    // 100 is the whole price; never 0, since the shop lists and repairs only
    // what has a price); optional, and without it the whole price, so a row
    // saved before the field keeps working. The shop pays sellPercent of the
    // price for an item it buys back in full condition (1 to 100;
    // optional, and without it DEFAULT_SELL_PERCENT; on save at most 100 less
    // discountPercent, rulesWrite).
    shop: z
      .object({
        silverPerGold: ruleInt(1, 10_000),
        copperPerSilver: ruleInt(1, 10_000),
        discountFrom: ruleInt(-1000, 1000),
        discountPercent: ruleInt(0, 100),
        surchargeBelow: ruleInt(-1000, 1000),
        surchargePercent: ruleInt(0, 1000),
        repairPercent: ruleInt(1, 100).optional(),
        sellPercent: ruleInt(1, 100).optional(),
        // The living shop of a small, medium or large size: every key and
        // every part optional, each with a DEFAULT_ value (lib/domain/shop.ts),
        // so a row saved before them, or a part left out in /system-admin,
        // reads the default. rulesWrite checks that a range's min is not
        // above its max, crossRefErrors that the haggle's skill is the game's.
        priceSpreadPercent: ruleInt(0, 50).optional(),
        share: shopSizeNumbers(ruleInt(1, 100)).optional(),
        stock: shopSizeRanges(ruleInt(0, SHOP_STOCK_MAX)).optional(),
        potionStock: shopSizeRanges(ruleInt(0, SHOP_STOCK_MAX)).optional(),
        dealPercent: shopRange(ruleInt(0, 90)).optional(),
        haggle: z
          .object({
            skill: z.string().trim().min(1).max(100).optional(),
            dc: ruleInt(1, 100).optional(),
            percent: ruleInt(0, 50).optional(),
            failPercent: ruleInt(0, 50).optional(),
          })
          .optional(),
        merchants: z.array(shopMerchant).max(SHOP_MERCHANTS_MAX).optional(),
      })
      .optional(),
  })
  .superRefine((r, ctx) => {
    const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: "custom", path, message });
    if (r.willpower.min > r.willpower.max) issue(["willpower", "max"], "willpower: max must not be below min");
    if (r.willpower.start < r.willpower.min || r.willpower.start > r.willpower.max) {
      issue(["willpower", "start"], "willpower: start must be between min and max");
    }
    if (r.worthiness.min > r.worthiness.max) issue(["worthiness", "max"], "worthiness: max must not be below min");
    // A shop's change in one coin is at most its rate less one: the cap of each coin must hold it.
    if (r.shop && (r.gold.max < r.shop.silverPerGold - 1 || r.gold.max < r.shop.copperPerSilver - 1)) {
      issue(["shop"], "shop: the most of each coin (gold.max) must be at least the rates less one");
    }
    if (!r.food.values.includes(0)) issue(["food", "values"], "food: the values must hold 0 (not set)");
    if (new Set(r.food.values).size !== r.food.values.length) issue(["food", "values"], "food: a value is listed twice");
  });

// ─── Potions ───────────────────────────────────────
//
// The potions a character carries, listed in the sheet's Potions section.
// The id is what a character's count is stored under, so it is a stable
// lower-case key; the name and labels can change. Counts are whole numbers
// from 0; a cap of 0 is no cap. The classes they name are checked against the
// classes kind by crossRefErrors.
const POTION_ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const potionCount = ruleInt(0, 999);
export const potionData = z.object({
  id: z.string().max(POTION_ID_MAX).regex(POTION_ID_RE, "lower-case id like mana-elixir"),
  name: z.string().trim().min(1).max(100),
  ...labels,
  effect: z.string().max(1000),
  effectSv: z.string().max(1000).optional(),
  start: potionCount,
  classStart: z.array(z.object({ class: z.string().trim().min(1), count: potionCount })).max(50).optional(),
  onlyClasses: z.array(z.string().trim().min(1)).max(50).optional(),
  max: potionCount,
  // What one costs in the DM's shop, like a weapon's ("25 gp"); a
  // potion without a price is not sold.
  cost: z.string().max(100).optional(),
  shop: shopTier,
  // What the sheet's Use button does besides taking one: an HP roll and an
  // Arcana gain, each up to the character's max. Empty or 0 is none.
  use: z
    .object({
      hpDice: hpRoll.optional(),
      arcana: ruleInt(0, 1000).optional(),
    })
    .optional(),
});
export const potions = z
  .object({ potions: z.array(potionData).max(50) })
  .superRefine((d, ctx) => {
    const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: "custom", path, message });
    const ids = new Set<string>();
    d.potions.forEach((p, i) => {
      if (ids.has(p.id)) issue(["potions", i, "id"], `potion "${p.id}" is listed twice`);
      ids.add(p.id);
      if (p.max > 0 && p.start > p.max) issue(["potions", i, "start"], `${p.name}: the start is above the max`);
      const classes = new Set<string>();
      (p.classStart ?? []).forEach((c, j) => {
        if (classes.has(c.class)) issue(["potions", i, "classStart", j, "class"], `${p.name}: the class "${c.class}" is listed twice`);
        classes.add(c.class);
        if (p.max > 0 && c.count > p.max) issue(["potions", i, "classStart", j, "count"], `${p.name}: the start for ${c.class} is above the max`);
      });
    });
  });

// ─── Creatures (the bestiary's game values) ─────────────
//
// One kind holds the threat tiers with their value bands, the morale levels,
// the swarm size (from how many together a creature takes its swarm tier),
// and one stat row per creature. Tiers and morale levels are data, so a
// creature's `tier` and `morale` name an id in the same document. Reading is
// tolerant (a stored row with one bad field keeps the rest, a creature without
// slug or name is dropped); saving is strict (creaturesWrite below).

/** The kind's name in system_data, also its tab in /system-admin. */
export const CREATURES_KIND = "creatures";

const DICE_RE = /^\d{1,2}d\d{1,3}([+-]\d{1,3})?$/;
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ID_RE = /^[a-z0-9]+(?:[_-][a-z0-9]+)*$/;

const optLabel = z.string().optional().catch(undefined);
const readNullableInt = z.union([z.null(), z.number().int()]).catch(null);
const readBand = z.object({ min: tolerantInt, max: tolerantInt }).nullable().catch(null);
const readDiceBand = z.object({ min: tolerantStr(), max: tolerantStr() }).nullable().catch(null);

const creatureTierRead = z.object({
  id: z.string().min(1),
  labelSv: optLabel,
  labelEn: optLabel,
  hp: readBand,
  armorHp: readBand,
  atk: readNullableInt,
  damage: readDiceBand,
  dodge: readNullableInt,
  parry: readNullableInt,
  toughness: readNullableInt,
  note: optLabel,
});
const creatureMoraleRead = z.object({ id: z.string().min(1), labelSv: optLabel, labelEn: optLabel });
const creatureAttackRead = z.object({
  name: z.string().min(1),
  nameSv: optLabel,
  atk: tolerantInt,
  damage: tolerantStr(),
  range: readNullableInt,
  note: tolerantStrNullable,
  noteSv: optLabel,
});
// A creature's texts can have a Swedish twin (nameSv, traitsSv, victorySv,
// armor.nameSv, an attack's nameSv and noteSv). Each is optional and stays
// absent when it is not stored (an absent key is not read as "" or []), and a
// blank one counts as missing: localizeCreature (domain/creatures.ts) then
// shows the English text. traitsSv replaces the whole list, never one trait.
/** One creature as it is read; its keys are the contract the MCP's copy is compared with (/api/contracts). */
export const CreatureSchema = z.object({
  slug: z.string().min(1),
  name: z.string().min(1),
  nameSv: optLabel,
  tier: tolerantStr(),
  swarmTier: tolerantStrNullable,
  hp: readNullableInt,
  armor: z.object({ name: tolerantStr(), nameSv: optLabel, hp: tolerantInt }).nullable().catch(null),
  attacks: tolerantArray(creatureAttackRead),
  reactions: z
    .object({ dodge: tolerantInt, parry: tolerantInt, toughness: tolerantInt, block: readNullableInt })
    .catch({ dodge: 0, parry: 0, toughness: 0, block: null }),
  traits: tolerantArray(z.string()),
  // Not tolerantArray: that reads a missing key as [], and an absent list must stay absent.
  traitsSv: z.array(z.string()).optional().catch(undefined),
  morale: tolerantStr(),
  victory: tolerantStrNullable,
  victorySv: optLabel,
});

export const creatures = z.object({
  /** The wiki book of the creatures' pages, and the text of the paragraph a page's stat row follows, in each language. */
  wiki: z.object({ book: tolerantStr(), after: tolerantStr(), afterSv: optLabel }).catch({ book: "", after: "" }),
  notes: tolerantArray(z.string()),
  /** From how many together a creature with a swarm tier takes it; null when the system gives no number. */
  swarmSize: z.number().int().min(1).nullable().catch(null),
  tiers: tolerantArray(creatureTierRead),
  morales: tolerantArray(creatureMoraleRead),
  creatures: tolerantArray(CreatureSchema),
});

export type CreaturesDefinition = z.output<typeof creatures>;
/** The creatures as the app reads them: with their texts in the languages the kind has no fields for (system_data_translations). */
export type Bestiary = CreaturesDefinition & { readonly texts?: KindTexts };
export type Creature = CreaturesDefinition["creatures"][number];
export type CreatureTier = CreaturesDefinition["tiers"][number];
export type CreatureMorale = CreaturesDefinition["morales"][number];
export type CreatureAttack = Creature["attacks"][number];

/** A creatures value with nothing in it: no tiers, no creatures. */
export const NO_CREATURES: CreaturesDefinition = {
  wiki: { book: "", after: "" },
  notes: [],
  swarmSize: null,
  tiers: [],
  morales: [],
  creatures: [],
};

const band = z
  .object({ min: z.number().int().min(0), max: z.number().int().min(0) })
  .refine((b) => b.min <= b.max, { message: "min must not be above max", path: ["max"] });
const dice = z.string().regex(DICE_RE, "dice like 2d6 or 1d8+2");
const reaction = z.number().int().min(-10).max(30);

const creatureTierWrite = z.object({
  id: z.string().regex(ID_RE, "lower-case id like very_dangerous"),
  ...labels,
  hp: band.nullable(),
  armorHp: band.nullable(),
  atk: z.number().int().min(-10).max(30).nullable(),
  damage: z.object({ min: dice, max: dice }).nullable(),
  dodge: reaction.nullable(),
  parry: reaction.nullable(),
  toughness: reaction.nullable(),
  note: z.string().optional(),
});
/** A Swedish text of a creature: left out when there is none, never stored blank. */
const svText = z.string().trim().min(1).optional();
const creatureWrite = z.object({
  slug: z.string().regex(SLUG_RE, "wiki page slug like blink-dog"),
  name: z.string().trim().min(1),
  nameSv: svText,
  tier: z.string().min(1),
  swarmTier: z.string().min(1).nullable(),
  hp: z.number().int().min(0).nullable(),
  armor: z.object({ name: z.string().trim().min(1), nameSv: svText, hp: z.number().int().min(0) }).nullable(),
  attacks: z.array(
    z.object({
      name: z.string().trim().min(1),
      nameSv: svText,
      atk: z.number().int().min(-10).max(30),
      damage: dice,
      range: z.number().int().min(0).nullable(),
      note: z.string().nullable(),
      noteSv: svText,
    }),
  ),
  reactions: z.object({ dodge: reaction, parry: reaction, toughness: reaction, block: reaction.nullable() }),
  traits: z.array(z.string().trim().min(1)),
  traitsSv: z.array(z.string().trim().min(1)).min(1).optional(),
  morale: z.string().min(1),
  victory: z.string().trim().min(1).nullable(),
  victorySv: svText,
});

export const creaturesWrite = z
  .object({
    wiki: z.object({ book: z.string().regex(SLUG_RE, "wiki book slug like bestiary"), after: z.string(), afterSv: svText }),
    notes: z.array(z.string()),
    swarmSize: z.number().int().min(1).max(1000).nullable(),
    tiers: z.array(creatureTierWrite).min(1),
    morales: z.array(z.object({ id: z.string().regex(ID_RE, "lower-case id like high"), ...labels })).min(1),
    creatures: z.array(creatureWrite),
  })
  .superRefine((d, ctx) => {
    const unique = (ids: string[], path: string, what: string) => {
      const seen = new Set<string>();
      ids.forEach((id, i) => {
        if (seen.has(id)) ctx.addIssue({ code: "custom", path: [path, i], message: `${what} "${id}" is listed twice` });
        seen.add(id);
      });
    };
    unique(d.tiers.map((t) => t.id), "tiers", "tier");
    unique(d.morales.map((m) => m.id), "morales", "morale level");
    unique(d.creatures.map((c) => c.slug), "creatures", "creature slug");
    const tierIds = new Set(d.tiers.map((t) => t.id));
    const moraleIds = new Set(d.morales.map((m) => m.id));
    d.creatures.forEach((c, i) => {
      if (!tierIds.has(c.tier)) {
        ctx.addIssue({ code: "custom", path: ["creatures", i, "tier"], message: `${c.name}: tier "${c.tier}" is not one of the tiers` });
      }
      if (c.swarmTier !== null && !tierIds.has(c.swarmTier)) {
        ctx.addIssue({ code: "custom", path: ["creatures", i, "swarmTier"], message: `${c.name}: swarm tier "${c.swarmTier}" is not one of the tiers` });
      }
      if (!moraleIds.has(c.morale)) {
        ctx.addIssue({ code: "custom", path: ["creatures", i, "morale"], message: `${c.name}: morale "${c.morale}" is not one of the morale levels` });
      }
    });
  });

/** The wiki book a creatures value points its slugs at, or null when it names none. */
export function creatureWikiBook(data: unknown): string | null {
  const parsed = z.object({ wiki: z.object({ book: z.string().min(1) }) }).safeParse(data);
  return parsed.success ? parsed.data.wiki.book : null;
}

export const KIND_SCHEMAS: Record<string, z.ZodTypeAny> = {
  races,
  classes,
  religions,
  weapons,
  armor,
  spells,
  transforms,
  attributes,
  theme,
  landing,
  palettes,
  voidCorruption,
  rules,
  potions,
  [CREATURES_KIND]: creatures,
};

// Saving (PUT /api/system-admin/[kind]) is stricter than reading. A misspelled
// avatar style ("pixel-art", "Bottts") is refused when it is saved, since it
// would otherwise turn every avatar into the default without a word. Reading
// stays tolerant (KIND_SCHEMAS, load.ts): a stored style that is no longer
// known falls back to the default style, and the rest of the stored theme
// is kept.
export const themeWrite = theme.extend({ avatarStyle: z.enum(AVATAR_STYLES) });

// A sale share above the price a buyer at the best Worthiness pays (100 less
// discountPercent) would pay more for an item than the shop takes for it, so
// buying and selling again would make money without end. Refused when
// the rules are saved; equal is safe, since a purchase rounds up and a sale
// rounds down. Reading stays tolerant: a stored row saved before the check is
// read as it is, and sellQuote never pays more than the discounted price.
export const rulesWrite = rules.superRefine((r, ctx) => {
  if (!r.shop) return;
  const most = 100 - r.shop.discountPercent;
  if ((r.shop.sellPercent ?? DEFAULT_SELL_PERCENT) > most) {
    ctx.addIssue({
      code: "custom",
      path: ["shop", "sellPercent"],
      // The path names the field: the message is the sentence after it (saveIssueLines).
      message: `must be at most ${most} (100 less discountPercent), or buying and selling again would make money`,
    });
  }
  // The living shop's ranges, as the game reads them (a part left out is its
  // default): a min above its max would leave nothing to roll.
  const visit = shopVisitRules(r.shop);
  const ranges: [(string | number)[], { min: number; max: number }][] = [
    [["shop", "dealPercent"], visit.dealPercent],
    ...CATALOG_SIZES.flatMap((size): [(string | number)[], { min: number; max: number }][] => [
      [["shop", "stock", size], visit.stock[size]],
      [["shop", "potionStock", size], visit.potionStock[size]],
    ]),
  ];
  for (const [path, range] of ranges) {
    if (range.min > range.max) ctx.addIssue({ code: "custom", path: [...path, "max"], message: `must not be below min (${range.min})` });
  }
  const ids = new Set<string>();
  (r.shop.merchants ?? []).forEach((m, i) => {
    if (ids.has(m.id)) ctx.addIssue({ code: "custom", path: ["shop", "merchants", i, "id"], message: `"${m.id}" is listed twice` });
    ids.add(m.id);
  });
});

/** A refused save's details (PUT /api/system-admin/[kind]): each issue as "path: message", the path named once. */
export function saveIssueLines(error: z.ZodError): string[] {
  return error.issues.map((i) => `${i.path.map(String).join(".")}: ${i.message}`);
}

export const KIND_WRITE_SCHEMAS: Record<string, z.ZodTypeAny> = {
  ...KIND_SCHEMAS,
  theme: themeWrite,
  rules: rulesWrite,
  [CREATURES_KIND]: creaturesWrite,
};

/**
 * The version of a kind the editor loaded and edits: its row's
 * updatedAt, or null when the kind had no row and read the seed. A save or
 * restore that sends it is refused with systemDataChanged (409) when the row
 * has changed since. Left out (a page from before the check), the save
 * replaces what is there.
 */
export const ExpectedUpdatedAtSchema = z.iso.datetime().nullable().optional();

/** POST /api/system-admin/[kind]/restore: which earlier version to put back. */
export const KindRestoreSchema = z.object({
  versionId: z.int().positive().max(2_147_483_647),
  expectedUpdatedAt: ExpectedUpdatedAtSchema,
});
export type KindRestore = z.infer<typeof KindRestoreSchema>;

/**
 * Cross-reference checks against the *other* kinds' current data. Returns a
 * list of human-readable problems (empty = ok). `refs` supplies the valid names
 * a reference may point at.
 */
export interface CrossRefs {
  attributeNames: string[];
  skillNames: string[];
  weaponNames: string[];
  classNames: string[];
  shieldNames: string[];
  armorNames: string[];
  bodyParts: string[];
  /**
   * What the other kinds use (the check went one way only): weapons, armor,
   * shields and body parts named in races' and classes' starting equipment, and
   * the classes the spells are listed under. Saving a kind without one of them
   * would leave the reference dangling.
   */
  usedBy?: {
    weapons: { name: string; by: string }[];
    armor: { name: string; by: string }[];
    shields: { name: string; by: string }[];
    bodyParts: { name: string; by: string }[];
    spellClasses: string[];
    /** The classes the potions start or are only for, with the potion that names each. */
    potionClasses?: { name: string; by: string }[];
  };
  /**
   * The stage names of the voidCorruption kind as it is live now (the saved
   * row, or the bundled seed). A character stores its step as a position in
   * the list, so a save that moves stages or changes their number is noted.
   */
  savedVoidStages?: string[];
  /**
   * The page slugs of the wiki book the creatures kind points at (its
   * `wiki.book`): null when that book does not exist, left out when the save
   * is not of the creatures kind.
   */
  creaturePages?: string[] | null;
}

type ClassEntry = {
  startingEquipment?: {
    weapon?: string;
    shield?: string;
    armor?: Record<string, string>;
  };
};

export interface CrossRefResult {
  /** Hard problems the game logic depends on - block saving. */
  errors: string[];
  /** Advisory mismatches (e.g. a bonus naming an unknown stat) - saved anyway. */
  warnings: string[];
}

/** A bonus line or row a save refuses, with the code and params of its error. */
export interface BonusProblem {
  code: "bonusUnknownStat" | "bonusNotWhole" | "bonusNoSign";
  params: { name: string; line: string };
}

/**
 * What is wrong with the bonuses of one entry (`name`), in either stored form:
 * a bonus whose stat is not in `statNames`, a value that is not a whole
 * number, or a line that starts with a number but has no sign (it reads as a
 * note and would count for nothing). With no stat names known, the stats are
 * not checked.
 */
export function bonusProblems(list: unknown, name: string, statNames: ReadonlySet<string>): BonusProblem[] {
  const problems: BonusProblem[] = [];
  const unknownStat = (stat: string) => statNames.size > 0 && !statNames.has(stat.trim());
  if (Array.isArray(list)) {
    for (const line of list) {
      if (typeof line !== "string") continue;
      const bonus = parseStatBonus(line);
      if (bonus && unknownStat(bonus.name)) problems.push({ code: "bonusUnknownStat", params: { name, line } });
      else if (!bonus && isUnsignedBonusLine(line)) problems.push({ code: "bonusNoSign", params: { name, line } });
    }
  } else if (list && typeof list === "object" && Array.isArray((list as { bonuses?: unknown }).bonuses)) {
    for (const raw of (list as { bonuses: unknown[] }).bonuses) {
      const b = (raw ?? {}) as { stat?: unknown; value?: unknown };
      const stat = typeof b.stat === "string" ? b.stat : "";
      const value = typeof b.value === "number" ? b.value : NaN;
      // A value that is no number is shown as it was sent.
      const line = Number.isNaN(value) ? `${String(b.value ?? "")} ${stat}`.trim() : formatStatBonus({ stat, value });
      if (!Number.isInteger(value)) problems.push({ code: "bonusNotWhole", params: { name, line } });
      else if (!stat.trim() || unknownStat(stat)) problems.push({ code: "bonusUnknownStat", params: { name, line } });
    }
  }
  return problems;
}

/** The kinds whose entries have bonuses in either stored form (ruleBonuses). */
const BONUS_KINDS = new Set(["races", "classes", "religions"]);

/**
 * The bonus problems of a save of races, classes or religions: each refuses
 * the save with its coded error (kind-save.ts). A bonus may name an attribute
 * or a skill, and a religion's also the starting worthiness.
 */
export function bonusSaveProblems(kind: string, data: unknown, refs: Pick<CrossRefs, "attributeNames" | "skillNames">): BonusProblem[] {
  if (!BONUS_KINDS.has(kind) || !data || typeof data !== "object") return [];
  const known = refs.attributeNames.length > 0 ? [...refs.attributeNames, ...refs.skillNames] : [];
  if (kind === "religions" && known.length > 0) known.push(WORTHINESS_BONUS_STAT);
  const statNames = new Set(known);
  const entries = (data as { data?: unknown }).data;
  if (!entries || typeof entries !== "object") return [];
  return Object.entries(entries as Record<string, { bonuses?: unknown } | null>).flatMap(([name, entry]) =>
    bonusProblems(entry?.bonuses, name, statNames),
  );
}

export function crossRefErrors(kind: string, data: unknown, refs: CrossRefs): CrossRefResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const statNames = new Set(refs.attributeNames.length > 0 ? [...refs.attributeNames, ...refs.skillNames] : []);
  // A reference is only enforced when the valid set is known (non-empty), so a
  // missing/empty source never produces false errors.
  const bad = (value: string | undefined, valid: string[]) =>
    !!value && valid.length > 0 && !valid.includes(value);

  if ((kind === "races" || kind === "classes" || kind === "religions") && data && typeof data === "object") {
    const d = (data as { data?: Record<string, ClassEntry> }).data ?? {};
    for (const [name, entry] of Object.entries(d)) {
      const where = `${kind} "${name}"`;
      // The bonuses are checked by bonusSaveProblems, which refuses the save.
      if (kind === "religions") continue;

      const se = entry.startingEquipment ?? {};
      if (bad(se.weapon, refs.weaponNames)) {
        errors.push(`${where}: starting weapon "${se.weapon}" is not a defined weapon.`);
      }
      if (bad(se.shield, refs.shieldNames)) {
        errors.push(`${where}: starting shield "${se.shield}" is not a defined shield.`);
      }
      for (const [slot, armorName] of Object.entries(se.armor ?? {})) {
        if (bad(slot, refs.bodyParts)) {
          errors.push(`${where}: armor slot "${slot}" is not a defined body part.`);
        }
        if (bad(armorName, refs.armorNames)) {
          errors.push(`${where}: starting armor "${armorName}" is not a defined armor.`);
        }
      }
    }
  }

  if (kind === "weapons" && data && typeof data === "object") {
    for (const w of (data as { weapons?: { name?: string; ability?: string }[] }).weapons ?? []) {
      // Compound abilities like "Strength/Dexterity" (finesse) are allowed;
      // check each part. Advisory only.
      const parts = (w.ability ?? "").split("/").map((s) => s.trim()).filter(Boolean);
      for (const part of parts) {
        if (bad(part, refs.attributeNames)) {
          warnings.push(`weapon "${w.name}": ability "${part}" is not an attribute.`);
        }
      }
    }
  }

  if (kind === "armor" && data && typeof data === "object") {
    for (const a of (data as { armor?: { name?: string; bodypart?: string }[] }).armor ?? []) {
      if (bad(a.bodypart, refs.bodyParts)) {
        errors.push(`armor "${a.name}": body part "${a.bodypart}" is not a defined body part.`);
      }
    }
    // An item stores the name of its sort, so two sorts cannot share one.
    const seen = new Set<string>();
    for (const slot of (data as { wearSlots?: { name?: string }[] }).wearSlots ?? []) {
      const name = (slot.name ?? "").trim().toLowerCase();
      if (seen.has(name)) errors.push(`worn equipment: the sort "${slot.name}" is listed twice.`);
      seen.add(name);
    }
  }

  // The other direction: a weapon, armor piece, shield or body part still
  // used as starting equipment cannot be removed or renamed away.
  const used = refs.usedBy;
  if (used && data && typeof data === "object") {
    const gone = (list: { name: string; by: string }[], names: string[], what: string) => {
      for (const u of list) {
        if (!names.includes(u.name)) errors.push(`${what} "${u.name}" is still the starting ${what} of ${u.by}.`);
      }
    };
    if (kind === "weapons") {
      gone(used.weapons, ((data as { weapons?: { name?: string }[] }).weapons ?? []).flatMap((w) => (w.name ? [w.name] : [])), "weapon");
    }
    if (kind === "armor") {
      const d = data as { armor?: { name?: string }[]; shields?: { name?: string }[]; bodyParts?: string[] };
      gone(used.armor, (d.armor ?? []).flatMap((a) => (a.name ? [a.name] : [])), "armor");
      gone(used.shields, (d.shields ?? []).flatMap((s) => (s.name ? [s.name] : [])), "shield");
      if (Array.isArray(d.bodyParts)) gone(used.bodyParts, d.bodyParts, "body part");
    }
    if (kind === "classes") {
      const names = (data as { names?: string[] }).names ?? Object.keys((data as { data?: object }).data ?? {});
      for (const cls of used.spellClasses) {
        if (!names.includes(cls)) warnings.push(`spells are still listed under class "${cls}", which this save removes.`);
      }
      for (const { name, by } of used.potionClasses ?? []) {
        if (!names.includes(name)) warnings.push(`${by} names class "${name}", which this save removes; edit the potions too.`);
      }
    }
  }

  // An armor disadvantage names a skill by its short form or its name
  // ("-1 Stl"), so two skills cannot share one.
  if (kind === "attributes" && data && typeof data === "object") {
    const skills = (data as { skills?: Record<string, { abbr?: string }> }).skills ?? {};
    const tokens = new Map<string, string>();
    for (const name of Object.keys(skills)) tokens.set(name, name);
    for (const [name, s] of Object.entries(skills)) {
      const abbr = s.abbr?.trim();
      if (!abbr || abbr === name) continue;
      const other = tokens.get(abbr);
      if (other) errors.push(`skill "${name}": short form "${abbr}" is already ${other === abbr ? "a skill name" : `the short form of "${other}"`}.`);
      else tokens.set(abbr, name);
    }
  }

  // Void corruption: a stage is named on the sheet and in the MCP, so two
  // cannot share a name; a stage after the one where the DM takes over is
  // never played.
  if (kind === "voidCorruption" && data && typeof data === "object") {
    const stages = (data as { stages?: { name?: string; gmTakesOver?: boolean; bonuses?: unknown }[] }).stages ?? [];
    const seen = new Set<string>();
    stages.forEach((stage, i) => {
      // A stage's bonuses are text lines; a problem is only noted.
      for (const p of bonusProblems(stage.bonuses, stage.name ?? "", statNames)) {
        warnings.push(`void corruption: ${apiErrorBody(p.code, p.params).error}`);
      }
      const name = (stage.name ?? "").trim().toLowerCase();
      if (seen.has(name)) errors.push(`void corruption: the stage "${stage.name}" is listed twice.`);
      seen.add(name);
      if (stage.gmTakesOver && i < stages.length - 1) {
        warnings.push(`void corruption: the DM takes over at "${stage.name}", so the stages after it are never played.`);
      }
    });
    if (refs.savedVoidStages && positionsChanged(refs.savedVoidStages, stages.map((s) => s.name ?? ""))) {
      warnings.push(
        "void corruption: the order or number of stages changed. A character keeps its step number, so a character on step n now stands at stage n of the new list.",
      );
    }
  }

  // The shop's haggle rolls a skill of the game: one it does not have would
  // count as 0 on every sheet.
  if (kind === "rules" && data && typeof data === "object") {
    const skill = (data as { shop?: { haggle?: { skill?: unknown } } }).shop?.haggle?.skill;
    if (typeof skill === "string" && bad(skill.trim(), [...refs.attributeNames, ...refs.skillNames])) {
      errors.push(`rules: the shop's haggle skill "${skill}" is not an attribute or skill of the game.`);
    }
  }

  // Potions: a class a potion names must be a class of the game, or its
  // starting count and who has it would silently apply to no one.
  if (kind === "potions" && data && typeof data === "object") {
    for (const p of (data as { potions?: { name?: string; classStart?: { class?: string }[]; onlyClasses?: string[] }[] }).potions ?? []) {
      for (const c of p.classStart ?? []) {
        if (bad(c.class, refs.classNames)) errors.push(`potions "${p.name}": the class "${c.class}" in the starting counts is not a defined class.`);
      }
      for (const c of p.onlyClasses ?? []) {
        if (bad(c, refs.classNames)) errors.push(`potions "${p.name}": the class "${c}" it is only for is not a defined class.`);
      }
    }
  }

  // A creature's slug names its bestiary page. A creature without one is
  // still saved (the page may come later), with a note.
  if (kind === CREATURES_KIND && refs.creaturePages !== undefined) {
    const parsed = creatures.safeParse(data);
    if (parsed.success) {
      const book = parsed.data.wiki.book;
      if (refs.creaturePages === null) {
        warnings.push(`creatures: the wiki has no book "${book}", so no creature has a page.`);
      } else {
        const pages = new Set(refs.creaturePages);
        for (const c of parsed.data.creatures) {
          if (!pages.has(c.slug)) warnings.push(`creature "${c.name}": the wiki book "${book}" has no page "${c.slug}".`);
        }
      }
    }
  }

  if (kind === "spells" && data && typeof data === "object") {
    for (const cls of Object.keys(data as object)) {
      if (refs.classNames.length > 0 && !refs.classNames.includes(cls)) {
        errors.push(`spells: "${cls}" is not a defined class.`);
      }
    }
  }

  return { errors, warnings };
}
