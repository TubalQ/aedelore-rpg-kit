import { ABILITY_TYPES } from "@/systems/types";
import { AVATAR_STYLES } from "@/lib/avatar/styles";
import { CREATURES_KIND } from "@/lib/schemas/system-data";
import { WORTHINESS_BONUS_STAT } from "@/lib/domain/rule-bonuses";
import { SHOP_TIERS } from "@/lib/schemas/shop";
import {
  DEFAULT_DEAL_PERCENT,
  DEFAULT_HAGGLE,
  DEFAULT_POTION_STOCK,
  DEFAULT_PRICE_SPREAD_PERCENT,
  DEFAULT_SELL_PERCENT,
  DEFAULT_SHOP_SHARE,
  DEFAULT_SHOP_STOCK,
  FULL_REPAIR_PERCENT,
  type Range,
} from "@/lib/domain/shop";
import { CATALOG_SIZES, type CatalogSize } from "@/lib/schemas/shop";
import { DEFAULT_BAG_OPEN_MINUTES } from "@/lib/domain/steal";
// Field specs that drive the graphical editors. Each editable kind is either a
// "record" (named entries: races, classes, religions) or a "list" (rows:
// weapons, armor). The spec says which fields an entry/row has and how to render
// them, including cross-reference dropdowns (a starting weapon must be a real
// weapon, a bonus must name a real attribute/skill).

import type { Field, KindSpec, Palette } from "@/lib/system-admin/spec-types";
export type { OptionSource, Field, Palette, KindSpec } from "@/lib/system-admin/spec-types";

// Display fonts bundled via next/font in app/layout.tsx. Switching is data
// (theme.displayFont); adding a NEW font needs code. Keys MUST match
// DISPLAY_FONT_VARS in app/layout.tsx.
export const DISPLAY_FONTS = ["Crimson Text", "Cinzel", "EB Garamond"];


// Curated accent + dim colour pairs.
export const PALETTES: Palette[] = [
  { label: "Gold", accent: "#c9a84c", dim: "#8a7333" },
  { label: "Crimson", accent: "#d13b3b", dim: "#8f2727" },
  { label: "Ember", accent: "#e0662f", dim: "#9c4620" },
  { label: "Rose", accent: "#e0407f", dim: "#9c2c58" },
  { label: "Violet", accent: "#9b5de5", dim: "#6b3fa0" },
  { label: "Azure", accent: "#4a90d9", dim: "#336497" },
  { label: "Emerald", accent: "#3fb37a", dim: "#2c7d55" },
  { label: "Teal", accent: "#2fb3b3", dim: "#207d7d" },
  { label: "Slate", accent: "#8a94a6", dim: "#5f6675" },
];

// The living shop's parts: a field per catalog size, each showing the
// default the game reads while the part is unset.
const SIZE_LABELS: Record<CatalogSize, string> = { small: "Small", medium: "Medium", large: "Large" };
const rangeField = (key: string, label: string, fallback: Range): Field => ({
  key,
  label,
  type: "object",
  fields: [
    { key: "min", label: "Min", type: "number", fallback: fallback.min },
    { key: "max", label: "Max", type: "number", fallback: fallback.max },
  ],
});
const perSizeRanges = (key: string, label: string, fallback: Readonly<Record<CatalogSize, Range>>): Field => ({
  key,
  label,
  type: "object",
  fields: CATALOG_SIZES.map((size) => rangeField(size, SIZE_LABELS[size], fallback[size])),
});

const startingEquipment: Field = {
  key: "startingEquipment",
  label: "Starting equipment",
  type: "object",
  fields: [
    { key: "weapon", label: "Weapon", type: "select", options: "weapons" },
    { key: "food", label: "Food", type: "text" },
    { key: "gold", label: "Gold", type: "number" },
    { key: "worthiness", label: "Worthiness", type: "number" },
    { key: "hp", label: "HP", type: "number" },
  ],
};

// Optional per-entry localized labels (the name the reader sees; without one
// the entry's name). Reused across the record specs; the AttributesEditor adds
// the same pair to its attribute/skill rows.
export const labelFields: Field[] = [
  { key: "labelSv", label: "Label (Svenska)", type: "text" },
  { key: "labelEn", label: "Label (English)", type: "text" },
];

export const SPECS: Record<string, KindSpec> = {
  races: {
    shape: "record",
    label: "Races",
    entry: [
      { key: "name", label: "Name", type: "text" },
      ...labelFields,
      { key: "bonuses", label: "Bonuses", type: "bonuses" },
      startingEquipment,
    ],
  },
  classes: {
    shape: "record",
    label: "Classes",
    rowLabel: "Class",
    entry: [
      { key: "name", label: "Name", type: "text" },
      ...labelFields,
      { key: "bonuses", label: "Bonuses", type: "bonuses" },
      { key: "abilityType", label: "Ability type", type: "select", options: [...ABILITY_TYPES] },
      { key: "arcanaMax", label: "Arcana max", type: "number" },
      { key: "arcanaStart", label: "Arcana start", type: "number" },
      { key: "spellSlots", label: "Spell slots", type: "number" },
      // Retired: characters that have the class keep it; no new choice offers it.
      { key: "retired", label: "Retired (existing characters only)", type: "checkbox" },
      {
        key: "startingEquipment",
        label: "Starting equipment",
        type: "object",
        fields: [
          { key: "weapon", label: "Weapon", type: "select", options: "weapons" },
          { key: "shield", label: "Shield", type: "text" },
          { key: "gold", label: "Gold", type: "number" },
          { key: "worthiness", label: "Worthiness", type: "number" },
          { key: "hpBonus", label: "HP bonus", type: "number" },
          { key: "abilities", label: "Abilities", type: "number" },
          { key: "spells", label: "Spells", type: "number" },
        ],
      },
    ],
  },
  religions: {
    shape: "record",
    label: "Religions",
    entry: [
      { key: "name", label: "Name", type: "text" },
      ...labelFields,
      { key: "deity", label: "Deity", type: "text" },
      { key: "description", label: "Description", type: "text" },
      // A religion's worthiness bonus sets where a new character starts on the scale.
      { key: "bonuses", label: "Bonuses", type: "bonuses", extraStats: [WORTHINESS_BONUS_STAT] },
      { key: "retired", label: "Retired (existing characters only)", type: "checkbox" },
    ],
  },
  weapons: {
    shape: "list",
    label: "Weapons",
    arrayKey: "weapons",
    scalars: [
      { key: "categories", label: "Weapon categories (groups the type dropdown)", type: "stringlist", itemLabel: "category" },
      { key: "subtypes", label: "Weapon subtypes", type: "stringlist", itemLabel: "subtype" },
      { key: "abilities", label: "Weapon abilities (governing attributes)", type: "stringlist", itemLabel: "ability" },
      {
        key: "ammunition",
        label: "Ammunition (sold in the shop as a pack row)",
        type: "objectlist",
        itemLabel: "ammunition",
        fields: [
          { key: "name", label: "Name (with the count, \"Arrows (20)\")", type: "text" },
          { key: "cost", label: "Cost (\"1 gp\")", type: "text" },
          { key: "shop", label: "Least shop it is sold in (empty: large; only with a price)", type: "select", options: [...SHOP_TIERS] },
        ],
      },
    ],
    row: [
      { key: "name", label: "Name", type: "text" },
      { key: "type", label: "Type", type: "text" },
      { key: "subtype", label: "Subtype", type: "text" },
      { key: "ability", label: "Ability", type: "select", options: "attributes" },
      { key: "bonus", label: "Bonus", type: "text" },
      { key: "damage", label: "Damage", type: "text" },
      { key: "range", label: "Range", type: "text" },
      { key: "break", label: "Break", type: "number" },
      { key: "cost", label: "Cost (as the wiki shows it, \"10 gp\")", type: "text" },
      { key: "shop", label: "Least shop it is sold in (empty: large; only with a price)", type: "select", options: [...SHOP_TIERS] },
    ],
  },
  armor: {
    shape: "list",
    label: "Armor",
    arrayKey: "armor",
    scalars: [
      { key: "baseAc", label: "Base AC (before armor)", type: "number" },
      { key: "bodyParts", label: "Body parts (armor slots)", type: "stringlist", itemLabel: "body part" },
      { key: "weights", label: "Armor weight classes", type: "stringlist", itemLabel: "weight" },
      {
        key: "shields",
        label: "Shields",
        type: "objectlist",
        itemLabel: "shield",
        fields: [
          { key: "name", label: "Name", type: "text" },
          { key: "hp", label: "HP", type: "number" },
          { key: "ac", label: "Block AC", type: "number" },
          { key: "damage", label: "Damage", type: "text" },
          { key: "disadvantage", label: "Disadvantage", type: "text" },
          { key: "cost", label: "Cost (\"8 gp\")", type: "text" },
          { key: "shop", label: "Least shop it is sold in (empty: large; only with a price)", type: "select", options: [...SHOP_TIERS] },
        ],
      },
      {
        key: "wearSlots",
        label: "Worn misc equipment: sorts and how many of each (an item without a sort counts as the last)",
        type: "objectlist",
        itemLabel: "sort",
        fields: [
          { key: "name", label: "Name (stored on the item)", type: "text" },
          { key: "labelSv", label: "Label (Svenska)", type: "text" },
          { key: "labelEn", label: "Label (English)", type: "text" },
          { key: "limit", label: "Worn at once", type: "number" },
        ],
      },
    ],
    row: [
      { key: "name", label: "Name", type: "text" },
      { key: "bodypart", label: "Body part", type: "select", options: "bodyparts" },
      { key: "type", label: "Type", type: "text" },
      { key: "hp", label: "HP", type: "number" },
      { key: "ac", label: "AC", type: "number" },
      { key: "disadvantage", label: "Disadvantage", type: "text" },
      { key: "cost", label: "Cost (as the wiki shows it, \"5 sp\")", type: "text" },
      { key: "shop", label: "Least shop it is sold in (empty: large; only with a price)", type: "select", options: [...SHOP_TIERS] },
    ],
  },
  // The stages of the Void corruption meter, in order: row 1 is step 1. The
  // sheet shows a stage's texts in the viewer's language; a Swedish field left
  // empty shows the English one.
  voidCorruption: {
    shape: "list",
    label: "Void corruption",
    arrayKey: "stages",
    ordered: true,
    rowLabel: "stage",
    row: [
      { key: "name", label: "Name (English, stable)", type: "text" },
      ...labelFields,
      { key: "description", label: "Description (English)", type: "textarea" },
      { key: "descriptionSv", label: "Description (Svenska)", type: "textarea" },
      { key: "boon", label: "Boon (English)", type: "textarea" },
      { key: "boonSv", label: "Boon (Svenska)", type: "textarea" },
      { key: "bonuses", label: "Bonuses (counted into the stats; a stage also has the bonuses of the stages before it)", type: "bonuses", lines: true },
      { key: "abilityName", label: "Void ability name (English)", type: "text" },
      { key: "abilityNameSv", label: "Void ability name (Svenska)", type: "text" },
      { key: "ability", label: "Void ability (English)", type: "textarea" },
      { key: "abilitySv", label: "Void ability (Svenska)", type: "textarea" },
      { key: "price", label: "Price (English)", type: "textarea" },
      { key: "priceSv", label: "Price (Svenska)", type: "textarea" },
      { key: "gmTakesOver", label: "The DM takes over the character from this stage", type: "checkbox" },
    ],
  },
  // The rules block: the bounds and starting values of the
  // sheet's values. A character save outside them is refused with the field
  // named; a value a character already has outside them still shows.
  rules: {
    shape: "single",
    label: "Rules",
    fields: [
      {
        key: "willpower",
        label: "Willpower",
        type: "object",
        fields: [
          { key: "min", label: "Min", type: "number" },
          { key: "max", label: "Max", type: "number" },
          { key: "start", label: "New characters start with", type: "number" },
          { key: "longRestGain", label: "A long rest gives back", type: "number" },
        ],
      },
      { key: "bleed", label: "Bleed", type: "object", fields: [{ key: "max", label: "Max", type: "number" }] },
      { key: "weakened", label: "Weakened", type: "object", fields: [{ key: "max", label: "Max", type: "number" }] },
      {
        key: "worthiness",
        label: "Worthiness",
        type: "object",
        fields: [
          { key: "min", label: "Min", type: "number" },
          { key: "max", label: "Max", type: "number" },
        ],
      },
      { key: "gold", label: "Coins (gold, silver, copper)", type: "object", fields: [{ key: "max", label: "Max of each coin", type: "number" }] },
      {
        key: "food",
        label: "Food",
        type: "object",
        fields: [{ key: "values", label: "Food die values (0 is not set; a race's or class's die like 1D6 gives 6)", type: "numberlist", itemLabel: "value" }],
      },
      { key: "weaponSlots", label: "Weapons carried at once", type: "number" },
      { key: "maxPointsPerFieldViaXp", label: "Max points per attribute/skill via XP (the DM has no cap)", type: "number" },
      // The sheet's rest buttons. Willpower: the long rest gives willpower's "A long rest gives back".
      {
        key: "rest",
        label: "Rest (the sheet's Short rest and Long rest buttons; a long rest also gives Willpower's 'A long rest gives back')",
        type: "object",
        fields: [
          { key: "short", label: "Short rest", type: "object", fields: [
          { key: "hpDice", label: "HP roll added, up to max (like 1D6; empty for none)", type: "text" },
          { key: "hpFull", label: "HP back to max", type: "checkbox" },
          { key: "arcanaGain", label: "Arcana added, up to max", type: "number" },
          { key: "arcanaFull", label: "Arcana back to max", type: "checkbox" },
          { key: "weakenedDown", label: "Weakened goes down by", type: "number" },
          { key: "weakenedClear", label: "Weakened back to 0", type: "checkbox" },
          { key: "refillTransforms", label: "Transform charges refilled", type: "checkbox" },
          { key: "note", label: "Reminder in the confirmation (English)", type: "textarea" },
          { key: "noteSv", label: "Reminder in the confirmation (Svenska)", type: "textarea" },
        ] },
          { key: "long", label: "Long rest", type: "object", fields: [
          { key: "hpDice", label: "HP roll added, up to max (like 1D6; empty for none)", type: "text" },
          { key: "hpFull", label: "HP back to max", type: "checkbox" },
          { key: "arcanaGain", label: "Arcana added, up to max", type: "number" },
          { key: "arcanaFull", label: "Arcana back to max", type: "checkbox" },
          { key: "weakenedDown", label: "Weakened goes down by", type: "number" },
          { key: "weakenedClear", label: "Weakened back to 0", type: "checkbox" },
          { key: "refillTransforms", label: "Transform charges refilled", type: "checkbox" },
          { key: "note", label: "Reminder in the confirmation (English)", type: "textarea" },
          { key: "noteSv", label: "Reminder in the confirmation (Svenska)", type: "textarea" },
        ] },
          { key: "bleedingBlocks", label: "A bleeding character gets nothing from a rest", type: "checkbox" },
          { key: "dmReleasesLong", label: "In a campaign, a long rest waits for the DM to release it", type: "checkbox" },
        ],
      },
      {
        key: "steal",
        label: "Stealing from companions (the sheet's steal button: 1D20 + the skill against the base + the target's skill, never below the least DC; the sheet's totals)",
        type: "object",
        fields: [
          { key: "skill", label: "Skill rolled (e.g. Sleight of Hand)", type: "text" },
          { key: "against", label: "The target's skill (e.g. Perception)", type: "text" },
          { key: "minSkill", label: "Least of the skill to try", type: "number" },
          { key: "dcBase", label: "DC base (added to the target's skill)", type: "number" },
          { key: "dcMin", label: "Least DC", type: "number" },
          { key: "bonusAttribute", label: "Attribute added for the classes below (empty for none)", type: "text" },
          { key: "bonusDivisor", label: "The attribute is divided by (rounded down)", type: "number" },
          { key: "bonusClasses", label: "Classes that add the attribute", type: "stringlist", itemLabel: "class" },
          {
            key: "bagOpenMinutes",
            label: `Minutes an opened bag stays open after the roll that opened it (1 to 120; then the try is spent; unset, ${DEFAULT_BAG_OPEN_MINUTES})`,
            type: "number",
            fallback: DEFAULT_BAG_OPEN_MINUTES,
          },
        ],
      },
      {
        key: "shop",
        label: "The DM's shop (the coins' rates, Worthiness's change of a price, and the repair price, each rounded up to a whole copper, and what the shop pays for a sale)",
        type: "object",
        fields: [
          { key: "silverPerGold", label: "Silver in one gold", type: "number" },
          { key: "copperPerSilver", label: "Copper in one silver", type: "number" },
          { key: "discountFrom", label: "Worthiness from which prices are cheaper", type: "number" },
          { key: "discountPercent", label: "Cheaper by (percent)", type: "number" },
          { key: "surchargeBelow", label: "Worthiness below which prices are dearer", type: "number" },
          { key: "surchargePercent", label: "Dearer by (percent)", type: "number" },
          {
            key: "repairPercent",
            label: "A repair costs (percent of the price for a fully broken item, 1 to 100; unset, the whole price)",
            type: "number",
            fallback: FULL_REPAIR_PERCENT,
          },
          {
            key: "sellPercent",
            label: `The shop pays for an item it buys back (percent of the price in full condition, less for damage, rounded down; 1 to 100, and at most 100 less "Cheaper by"; unset, ${DEFAULT_SELL_PERCENT})`,
            type: "number",
            fallback: DEFAULT_SELL_PERCENT,
          },
          {
            key: "priceSpreadPercent",
            label: `A small, medium or large shop rolls each item's price this many percent either way, each time it opens (0 to 50; unset, ${DEFAULT_PRICE_SPREAD_PERCENT})`,
            type: "number",
            fallback: DEFAULT_PRICE_SPREAD_PERCENT,
          },
          {
            key: "share",
            label: "Percent of the size's weapons, armor and shields on the shelf each visit (1 to 100; potions and ammunition are always there)",
            type: "object",
            fields: CATALOG_SIZES.map((size): Field => ({ key: size, label: SIZE_LABELS[size], type: "number", fallback: DEFAULT_SHOP_SHARE[size] })),
          },
          perSizeRanges("stock", "How many of each weapon, armor piece and shield a visit has", DEFAULT_SHOP_STOCK),
          perSizeRanges("potionStock", "How many of each potion and ammunition a visit has", DEFAULT_POTION_STOCK),
          rangeField("dealPercent", "Today's find: one weapon, armor piece or shield this many percent below its price, only one of it (0 to 90)", DEFAULT_DEAL_PERCENT),
          {
            key: "haggle",
            label: "Haggling: once per character and visit, 1D20 + the skill against the DC (never shown to the player); a natural 20 succeeds, a natural 1 fails",
            type: "object",
            fields: [
              { key: "skill", label: `Skill rolled (unset, ${DEFAULT_HAGGLE.skill})`, type: "text" },
              { key: "dc", label: "DC", type: "number", fallback: DEFAULT_HAGGLE.dc },
              { key: "percent", label: "Success: purchases cheaper by (percent)", type: "number", fallback: DEFAULT_HAGGLE.percent },
              { key: "failPercent", label: "Failure: purchases dearer by (percent)", type: "number", fallback: DEFAULT_HAGGLE.failPercent },
            ],
          },
          {
            key: "merchants",
            label: "Merchants: a visit picks one whose sizes hold the shop's size (none listed: no merchant). The DM can rename them for a visit.",
            type: "objectlist",
            itemLabel: "merchant",
            fields: [
              { key: "name", label: "Name", type: "text" },
              { key: "id", label: "Id (stable, lower-case, like jane-trader)", type: "text" },
              { key: "race", label: "Race", type: "text" },
              { key: "sizes", label: "Shop sizes (small, medium, large)", type: "stringlist", itemLabel: "size" },
              { key: "lineEn", label: "Line about them (English)", type: "textarea" },
              { key: "lineSv", label: "Line about them (Svenska)", type: "textarea" },
            ],
          },
        ],
      },
    ],
  },
  // The potions a character carries, listed in the sheet's Potions
  // section. The id is what a character's count is stored under: keep it.
  potions: {
    shape: "list",
    label: "Potions",
    arrayKey: "potions",
    rowLabel: "potion",
    row: [
      { key: "id", label: "Id (stable, lower-case, like mana-elixir; never change it)", type: "text" },
      { key: "name", label: "Name (English)", type: "text" },
      ...labelFields,
      { key: "effect", label: "Effect (English)", type: "textarea" },
      { key: "effectSv", label: "Effect (Svenska)", type: "textarea" },
      { key: "start", label: "Every new character starts with", type: "number" },
      {
        key: "classStart",
        label: "Starting count per class (instead of the above)",
        type: "objectlist",
        itemLabel: "class",
        fields: [
          { key: "class", label: "Class", type: "select", options: "classes" },
          { key: "count", label: "Starts with", type: "number" },
        ],
      },
      { key: "onlyClasses", label: "Only these classes have it (empty: every class)", type: "stringlist", itemLabel: "class" },
      { key: "max", label: "Max carried (0 is no cap)", type: "number" },
      { key: "cost", label: "Cost in the shop (\"25 gp\"; empty: not sold)", type: "text" },
      { key: "shop", label: "Least shop it is sold in (empty: large; only with a price)", type: "select", options: [...SHOP_TIERS] },
      {
        key: "use",
        label: "What the Use button does besides taking one (the effect text says the rest)",
        type: "object",
        fields: [
          { key: "hpDice", label: "HP roll added, up to max (like 1D10; empty for none)", type: "text" },
          { key: "arcana", label: "Arcana added, up to max (0 for none)", type: "number" },
        ],
      },
    ],
  },
  spells: {
    shape: "grouped",
    label: "Spells & Abilities",
    groupSource: "classes",
    row: [
      { key: "name", label: "Name", type: "text" },
      { key: "desc", label: "Description", type: "text" },
      { key: "damage", label: "Damage", type: "text" },
      { key: "check", label: "Check", type: "text" },
      { key: "arcana", label: "Arcana cost", type: "number" },
      { key: "weakened", label: "Weakened cost", type: "number" },
      { key: "gain", label: "Gain", type: "number" },
      { key: "dc", label: "DC", type: "number" },
    ],
  },
  // Rendered by a dedicated AttributesEditor (system-admin/attributes-editor.tsx), not the
  // generic SingleEditor - the attributes kind holds attribute + skill
  // DEFINITIONS (records + parallel name arrays) plus the rules scalars. The
  // fields below are the editable rules scalars (the editor renders them);
  // attribute/skill definitions are edited as lists in that component.
  attributes: {
    shape: "single",
    label: "Attributes",
    fields: [
      { key: "freePointsTotal", label: "Free points at creation", type: "number" },
      { key: "maxPointsPerField", label: "Max points per attribute/skill (creation)", type: "number" },
      { key: "xpPerPoint", label: "XP cost per point (after creation)", type: "number" },
    ],
  },
  theme: {
    shape: "single",
    label: "Theme",
    palette: PALETTES,
    fields: [
      { key: "name", label: "Name (brand)", type: "text" },
      { key: "description", label: "Description", type: "text" },
      { key: "tagline", label: "Tagline", type: "text" },
      { key: "avatarStyle", label: "Avatar style", type: "select", options: [...AVATAR_STYLES] },
      { key: "displayFont", label: "Display font", type: "select", options: DISPLAY_FONTS },
      {
        key: "hero",
        label: "Hero (landing splash)",
        type: "object",
        fields: [
          { key: "image", label: "Background image filename", type: "text" },
          { key: "eyebrow", label: "Eyebrow text", type: "text" },
        ],
      },
    ],
  },
  // Rendered by a dedicated PalettesEditor (a plain Record<id, palette>, not the
  // {names,data} record shape). The empty spec just registers the editor tab.
  palettes: {
    shape: "single",
    label: "Palettes",
    fields: [],
  },
  // Rendered by a dedicated CreaturesEditor (tiers with their bands, morale
  // levels, one row per creature). The empty spec registers the editor tab.
  [CREATURES_KIND]: {
    shape: "single",
    label: "Creatures",
    fields: [],
  },
  landing: {
    shape: "single",
    label: "Landing page",
    fields: [
      { key: "brandLetter", label: "Brand letter", type: "text" },
      { key: "footer", label: "Footer text", type: "text" },
      { key: "footerSv", label: "Footer text (Svenska)", type: "text" },
      {
        key: "sideNav",
        label: "Links at the top",
        type: "objectlist",
        itemLabel: "link",
        fields: [
          { key: "href", label: "Link (href)", type: "text" },
          { key: "label", label: "Label", type: "text" },
          { key: "labelSv", label: "Label (Svenska)", type: "text" },
        ],
      },
      {
        key: "hero",
        label: "Hero call-to-action",
        type: "object",
        fields: [
          {
            key: "ctaPrimary",
            label: "Primary button",
            type: "object",
            fields: [
              { key: "label", label: "Label", type: "text" },
              { key: "labelSv", label: "Label (Svenska)", type: "text" },
              { key: "href", label: "Link", type: "text" },
            ],
          },
          {
            key: "ctaSecondary",
            label: "Secondary button",
            type: "object",
            fields: [
              { key: "label", label: "Label", type: "text" },
              { key: "labelSv", label: "Label (Svenska)", type: "text" },
              { key: "href", label: "Link", type: "text" },
            ],
          },
          { key: "image", label: "Art, address (blank: the theme's hero image)", type: "text" },
          { key: "imageMobile", label: "Art for phones, address", type: "text" },
          { key: "overline", label: "Line over the name", type: "text" },
          { key: "overlineSv", label: "Line over the name (Svenska)", type: "text" },
          { key: "line", label: "Line under the art (blank: the tagline)", type: "text" },
          { key: "lineSv", label: "Line under the art (Svenska)", type: "text" },
          { key: "intro", label: "What the game is, under the line", type: "textarea" },
          { key: "introSv", label: "What the game is, under the line (Svenska)", type: "textarea" },
        ],
      },
      {
        key: "seo",
        label: "Search engines",
        type: "object",
        fields: [
          { key: "title", label: "Page title", type: "text" },
          { key: "titleSv", label: "Page title (Svenska)", type: "text" },
          { key: "description", label: "Description", type: "textarea" },
          { key: "descriptionSv", label: "Description (Svenska)", type: "textarea" },
        ],
      },
      {
        key: "questions",
        label: "Questions",
        type: "object",
        fields: [
          { key: "text", label: "Text", type: "textarea" },
          { key: "textSv", label: "Text (Svenska)", type: "textarea" },
          { key: "closing", label: "Closing line", type: "textarea" },
          { key: "closingSv", label: "Closing line (Svenska)", type: "textarea" },
        ],
      },
      {
        key: "map",
        label: "Map",
        type: "object",
        fields: [
          { key: "image", label: "Image, address", type: "text" },
          { key: "label", label: "Button", type: "text" },
          { key: "labelSv", label: "Button (Svenska)", type: "text" },
          { key: "href", label: "Link", type: "text" },
        ],
      },
      {
        key: "ways",
        label: "Ways in",
        type: "objectlist",
        itemLabel: "way",
        fields: [
          { key: "title", label: "Title", type: "text" },
          { key: "titleSv", label: "Title (Svenska)", type: "text" },
          { key: "text", label: "Text", type: "text" },
          { key: "textSv", label: "Text (Svenska)", type: "text" },
          { key: "href", label: "Link", type: "text" },
        ],
      },
      {
        key: "book",
        label: "Book to download",
        type: "object",
        fields: [
          { key: "heading", label: "Heading", type: "text" },
          { key: "headingSv", label: "Heading (Svenska)", type: "text" },
          { key: "text", label: "Text", type: "textarea" },
          { key: "textSv", label: "Text (Svenska)", type: "textarea" },
          { key: "label", label: "Button", type: "text" },
          { key: "labelSv", label: "Button (Svenska)", type: "text" },
          { key: "cover", label: "Cover, address", type: "text" },
          { key: "file", label: "PDF file name (under uploads/book/)", type: "text" },
          { key: "author", label: "Author (on the book page)", type: "text" },
        ],
      },
      {
        key: "world",
        label: "Chapter – The World",
        type: "object",
        fields: [
          { key: "chapter", label: "Chapter label", type: "text" },
          { key: "heading", label: "Heading", type: "text" },
          {
            key: "verses",
            label: "Verses",
            type: "objectlist",
            itemLabel: "verse",
            fields: [
              { key: "num", label: "Numeral", type: "text" },
              { key: "text", label: "Text", type: "textarea" },
            ],
          },
        ],
      },
      {
        key: "cinematic",
        label: "Cinematic band",
        type: "object",
        fields: [
          { key: "image", label: "Image filename", type: "text" },
          { key: "quote", label: "Quote", type: "textarea" },
          { key: "label", label: "Caption", type: "text" },
        ],
      },
      {
        key: "ages",
        label: "Chapter – Ages Past",
        type: "object",
        fields: [
          { key: "chapter", label: "Chapter label", type: "text" },
          { key: "heading", label: "Heading", type: "text" },
          {
            key: "verses",
            label: "Verses",
            type: "objectlist",
            itemLabel: "verse",
            fields: [
              { key: "num", label: "Numeral", type: "text" },
              { key: "text", label: "Text", type: "textarea" },
            ],
          },
        ],
      },
      {
        key: "races",
        label: "Chapter – Races",
        type: "object",
        fields: [
          { key: "chapter", label: "Chapter label", type: "text" },
          { key: "heading", label: "Heading", type: "text" },
          { key: "headingSv", label: "Heading (Svenska)", type: "text" },
          { key: "wikiBook", label: "Wiki book slug", type: "text" },
          {
            key: "items",
            label: "Race cards",
            type: "objectlist",
            itemLabel: "race",
            fields: [
              { key: "name", label: "Name", type: "text" },
              { key: "nameSv", label: "Name (Svenska)", type: "text" },
              { key: "desc", label: "Description", type: "textarea" },
              { key: "descSv", label: "Description (Svenska)", type: "textarea" },
            ],
          },
        ],
      },
      {
        key: "classes",
        label: "Chapter – Classes",
        type: "object",
        fields: [
          { key: "chapter", label: "Chapter label", type: "text" },
          { key: "heading", label: "Heading", type: "text" },
          { key: "headingSv", label: "Heading (Svenska)", type: "text" },
          { key: "wikiBook", label: "Wiki book slug", type: "text" },
          {
            key: "items",
            label: "Class cards",
            type: "objectlist",
            itemLabel: "class",
            fields: [
              { key: "name", label: "Name", type: "text" },
              { key: "nameSv", label: "Name (Svenska)", type: "text" },
              { key: "slug", label: "Wiki slug", type: "text" },
              { key: "desc", label: "Description", type: "textarea" },
              { key: "descSv", label: "Description (Svenska)", type: "textarea" },
            ],
          },
        ],
      },
    ],
  },
};

export const EDITABLE_KINDS = Object.keys(SPECS);
