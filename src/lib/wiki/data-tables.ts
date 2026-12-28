import { translate, type TranslationKey } from "@/lib/i18n";
import { labelIn, textIn, type KindTexts } from "@/lib/i18n/game-texts";
import { BASE_LOCALE, TRANSLATED_LOCALES } from "@/lib/i18n/locales";
import type { Locale } from "@/lib/schemas/preferences";
import type { Bestiary, Creature } from "@/lib/schemas/system-data";
import { abilityAttributes, getModifier } from "@/lib/domain/attributes";
import { findMorale, findTier, localizeCreature } from "@/lib/domain/creatures";
import type { ActiveSystem } from "@/systems/types";
import type { GameTableId, GameTableRef, GameTableView } from "./game-tables";

// A wiki game table as rows of text, built from the game data when the page
// is read: the web shows it in the reader's language (GameTable.tsx), and the
// public wiki API writes it into the page's HTML in the language asked for
// (fill-game-tables.ts; English without one). The void stages have their own table (VoidStages),
// and a creature's stat row its own component on the web (CreatureStats); the
// API writes the row from creatureTableModel.

/** A cell: the same in every language (a weapon's name), or a text per language; the English one shows in a language left out. */
export type TableText = string | (Readonly<Partial<Record<Locale, string>>> & { readonly en: string });

export interface GameTableColumn {
  readonly label: TranslationKey;
  readonly align?: "right";
}

export interface GameTableModel {
  readonly columns: readonly GameTableColumn[];
  readonly rows: readonly (readonly TableText[])[];
  /** A line under the table (the base AC under the body parts). */
  readonly note?: { readonly key: TranslationKey; readonly vars: Record<string, string | number> };
  /** What shows instead of an empty table. */
  readonly empty: { readonly key: TranslationKey; readonly vars: Record<string, string | number> };
}

/** The tables built from the game system (the creature's row is read from the creatures kind). */
export type DataTableId = Exclude<GameTableId, "void-stages" | "creature">;

/** The modifier table runs to this many points (getModifier has no cap; characters rarely pass it). */
export const MODIFIER_TABLE_POINTS = 20;

const NONE = "-";
/** The languages after English and Swedish in which `text` differs from the English `en`. */
const further = (en: string, text: (locale: Locale) => string): Partial<Record<Locale, string>> =>
  Object.fromEntries(TRANSLATED_LOCALES.flatMap((l) => (text(l) === en ? [] : [[l, text(l)]])));
const perLocale = (text: (locale: Locale) => string): TableText => {
  const en = text(BASE_LOCALE);
  return { sv: text("sv"), en, ...further(en, text) };
};
const labelled = (name: string, entry: { labelSv?: string; labelEn?: string } | undefined, texts: KindTexts | undefined): TableText =>
  perLocale((locale) => labelIn(texts, name, entry, locale));
/** A text the data has in English only: the same in every language until it is translated. */
const translated = (en: string, texts: KindTexts | undefined): TableText => {
  const others = further(en, (locale) => textIn(texts, en, locale));
  return Object.keys(others).length ? { en, ...others } : en;
};
const signed = (n: number): string => (n < 0 ? `${n}` : `+${n}`);
const span = (values: readonly number[]): string => {
  if (values.length === 0) return NONE;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  return lo === hi ? `${lo}` : `${lo}-${hi}`;
};
const own = <T>(record: Readonly<Record<string, T>>, key: string): T | undefined =>
  Object.hasOwn(record, key) ? record[key] : undefined;

/** A cell's text in one language: the English one for a language the cell has no text in. */
export function cellText(text: TableText, locale: Locale): string {
  return typeof text === "string" ? text : text[locale] ?? text.en;
}

const joined = (parts: readonly TableText[], sep: string): TableText => perLocale((locale) => parts.map((p) => cellText(p, locale)).join(sep));

/** Points to modifier, grouped where getModifier gives the same value ("1-2 | +1"). */
function modifiers(): GameTableModel {
  const rows: TableText[][] = [];
  let from = 1;
  for (let v = 1; v <= MODIFIER_TABLE_POINTS; v++) {
    if (v === MODIFIER_TABLE_POINTS || getModifier(v + 1) !== getModifier(v)) {
      rows.push([from === v ? `${v}` : `${from}-${v}`, signed(getModifier(v))]);
      from = v + 1;
    }
  }
  return {
    columns: [{ label: "gameTable.points" }, { label: "gameTable.modifier", align: "right" }],
    rows,
    empty: { key: "gameTable.empty", vars: {} },
  };
}

function attributes(s: ActiveSystem): GameTableModel {
  const { attributeNames, attributes: defs, skills } = s.attributes;
  const rows = attributeNames.flatMap((name): TableText[][] => {
    const a = own(defs, name);
    if (!a) return [];
    const texts = s.texts?.attributes;
    const skillNames = a.skills.map((sk) => labelled(sk, own(skills, sk), texts));
    return [[
      labelled(name, a, texts),
      a.abbr?.trim() || NONE,
      skillNames.length ? joined(skillNames, ", ") : NONE,
      translated(a.description, texts) || NONE,
    ]];
  });
  return {
    columns: [{ label: "gameTable.attribute" }, { label: "gameTable.abbr" }, { label: "gameTable.skills" }, { label: "gameTable.description" }],
    rows,
    empty: { key: "gameTable.empty", vars: {} },
  };
}

function bodyParts(s: ActiveSystem): GameTableModel {
  const { bodyParts: parts, bodyPartLabels, armor, baseAc } = s.armor;
  const rows = parts.map((part): TableText[] => {
    const pieces = armor.filter((a) => a.bodypart === part);
    return [
      labelled(part, bodyPartLabels ? own(bodyPartLabels, part) : undefined, s.texts?.armor),
      pieces.length ? pieces.map((a) => a.name).join(", ") : NONE,
      span(pieces.map((a) => a.ac)),
      span(pieces.map((a) => a.hp)),
    ];
  });
  return {
    columns: [
      { label: "gameTable.bodyPart" },
      { label: "gameTable.armorPieces" },
      { label: "gameTable.ac", align: "right" },
      { label: "gameTable.hp", align: "right" },
    ],
    rows,
    note: { key: "gameTable.baseAc", vars: { ac: baseAc } },
    empty: { key: "gameTable.empty", vars: {} },
  };
}

function weapons(s: ActiveSystem, of: string | undefined): GameTableModel {
  const list = s.weapons.weapons.filter((w) => of === undefined || w.type === of);
  return {
    columns: [
      { label: "gameTable.weapon" },
      { label: "gameTable.type" },
      { label: "gameTable.ability" },
      { label: "gameTable.attackBonus", align: "right" },
      { label: "gameTable.damage" },
      { label: "gameTable.range", align: "right" },
      { label: "gameTable.break", align: "right" },
      { label: "gameTable.cost", align: "right" },
    ],
    rows: list.map((w) => {
      const parts = abilityAttributes(w.ability);
      const ability: TableText = parts.length
        ? joined(parts.map((p) => labelled(p, own(s.attributes.attributes, p), s.texts?.attributes)), " / ")
        : NONE;
      const type = w.subtype || w.type;
      return [w.name, labelled(type, s.weapons.typeLabels ? own(s.weapons.typeLabels, type) : undefined, s.texts?.weapons), ability, w.bonus, w.damage, w.range, `${w.break}`, w.cost?.trim() || NONE];
    }),
    empty: { key: of === undefined ? "gameTable.empty" : "gameTable.emptyPart", vars: { of: of ?? "" } },
  };
}

function ammunition(s: ActiveSystem): GameTableModel {
  return {
    columns: [{ label: "gameTable.item" }, { label: "gameTable.cost", align: "right" }],
    rows: s.weapons.ammunition.map((a) => [a.name, a.cost || NONE]),
    empty: { key: "gameTable.empty", vars: {} },
  };
}

function armor(s: ActiveSystem, of: string | undefined): GameTableModel {
  const list = s.armor.armor.filter((a) => of === undefined || a.bodypart === of);
  const labels = s.armor.bodyPartLabels;
  const withPart = of === undefined;
  return {
    columns: [
      { label: "gameTable.name" },
      ...(withPart ? [{ label: "gameTable.bodyPart" } as const] : []),
      { label: "gameTable.type" },
      { label: "gameTable.hp", align: "right" },
      { label: "gameTable.ac", align: "right" },
      { label: "gameTable.disadvantage" },
      { label: "gameTable.cost", align: "right" },
    ],
    rows: list.map((a) => [
      a.name,
      ...(withPart ? [labelled(a.bodypart, labels ? own(labels, a.bodypart) : undefined, s.texts?.armor)] : []),
      labelled(a.type, s.armor.weightLabels ? own(s.armor.weightLabels, a.type) : undefined, s.texts?.armor),
      `${a.hp}`,
      `${a.ac}`,
      translated(a.disadvantage ?? "", s.texts?.armor) || NONE,
      a.cost?.trim() || NONE,
    ]),
    empty: { key: withPart ? "gameTable.empty" : "gameTable.emptyPart", vars: { of: of ?? "" } },
  };
}

function shields(s: ActiveSystem): GameTableModel {
  return {
    columns: [
      { label: "gameTable.name" },
      { label: "gameTable.hp", align: "right" },
      { label: "gameTable.blockAc", align: "right" },
      { label: "gameTable.damage" },
      { label: "gameTable.disadvantage" },
      { label: "gameTable.cost", align: "right" },
    ],
    rows: s.armor.shields.map((sh) => [sh.name, `${sh.hp}`, `${sh.ac}`, sh.damage, translated(sh.disadvantage ?? "", s.texts?.armor) || NONE, sh.cost?.trim() || NONE]),
    empty: { key: "gameTable.empty", vars: {} },
  };
}

/** Whether a check already names its DC ("1D20 + Stealth, DC 10"), so a DC column would only repeat it. */
const checkNamesDc = (check: string | null, dc: number): boolean => !!check && new RegExp(`\\bDC\\s*${dc}\\b`).test(check);

/**
 * One class's abilities or spells. The cost columns follow the list itself: an
 * Arcana column when any entry costs Arcana and a Weakened column when any costs
 * Weakened, so a class that pays with both shows both; a list that costs
 * nothing shows the class's own resource. The DC has a column only when a
 * check does not already name it. The compact view leaves out the descriptions.
 */
function abilities(s: ActiveSystem, of: string | undefined, view: GameTableView | undefined): GameTableModel {
  const cls = of === undefined ? undefined : own(s.classes.data, of);
  const list = of === undefined ? [] : own(s.spells, of) ?? [];
  const costsArcana = list.some((sp) => sp.arcana !== null);
  const costsWeakened = list.some((sp) => sp.weakened !== null);
  const arcana = costsArcana || (!costsWeakened && cls?.abilityType === "arcana");
  const weakened = costsWeakened || !arcana;
  const dc = list.some((sp) => sp.dc !== null && !checkNamesDc(sp.check, sp.dc));
  const full = view !== "compact";
  const num = (n: number | null): string => (n === null ? NONE : `${n}`);
  const columns: GameTableColumn[] = [
    { label: "gameTable.abilityName" },
    { label: "gameTable.check" },
    ...(dc ? [{ label: "gameTable.dc", align: "right" } as const] : []),
    ...(arcana ? [{ label: "gameTable.arcanaCost", align: "right" } as const] : []),
    ...(weakened ? [{ label: "gameTable.weakenedCost", align: "right" } as const] : []),
    { label: "gameTable.gain", align: "right" },
    { label: "gameTable.effect" },
    ...(full ? [{ label: "gameTable.description" } as const] : []),
  ];
  return {
    columns,
    rows: list.map((sp) => [
      sp.name,
      sp.check === null ? NONE : translated(sp.check, s.texts?.spells),
      ...(dc ? [num(sp.dc)] : []),
      ...(arcana ? [num(sp.arcana)] : []),
      ...(weakened ? [num(sp.weakened)] : []),
      sp.gain === null ? NONE : signed(sp.gain),
      // A spell that deals no damage has "0" in the data; it shows as no effect.
      sp.damage && sp.damage.trim() !== "0" ? translated(sp.damage, s.texts?.spells) : NONE,
      ...(full ? [translated(sp.desc, s.texts?.spells) || NONE] : []),
    ]),
    empty: { key: "gameTable.emptyPart", vars: { of: of ?? "" } },
  };
}

/**
 * The classes that cast with Arcana, with their maximum and starting Arcana.
 * A retired class is left out: the rules show what a new character can be.
 */
function arcanaTable(s: ActiveSystem): GameTableModel {
  const rows = s.classes.names.flatMap((name): TableText[][] => {
    const c = own(s.classes.data, name);
    return c?.abilityType === "arcana" && c.retired !== true ? [[labelled(name, c, s.texts?.classes), `${c.arcanaMax}`, `${c.arcanaStart}`]] : [];
  });
  return {
    columns: [
      { label: "gameTable.class" },
      { label: "gameTable.arcanaMax", align: "right" },
      { label: "gameTable.arcanaStart", align: "right" },
    ],
    rows,
    empty: { key: "gameTable.empty", vars: {} },
  };
}

/** A UI text in every language, for a cell. */
const uiText = (key: TranslationKey, vars?: Record<string, string | number>): TableText => perLocale((locale) => translate(key, locale, vars));

/**
 * A creature's stat row from the creatures kind as a table of label and value,
 * the same values CreatureStats shows: tier, swarm tier, HP, armor, reactions,
 * morale, attacks, traits and the victory condition. The creature's own texts
 * are in every language too (localizeCreature: a missing one is the English
 * one).
 */
export function creatureTableModel(creature: Creature, data: Bestiary): GameTableModel {
  const sv = localizeCreature(creature, "sv", data);
  const own = (pick: (c: Creature, locale: Locale) => string): TableText => perLocale((locale) => pick(localizeCreature(creature, locale, data), locale));
  const r = creature.reactions;
  const reactions = joined(
    [
      joined([uiText("creature.dodge"), signed(r.dodge)], " "),
      joined([uiText("creature.parry"), signed(r.parry)], " "),
      joined([uiText("creature.toughness"), signed(r.toughness)], " "),
      joined([uiText("creature.block"), r.block === null ? uiText("creature.noShield") : signed(r.block)], " "),
    ],
    " · ",
  );
  const attacks = (c: Creature, locale: Locale): string =>
    c.attacks
      .map((a) =>
        [`${a.name} ${signed(a.atk)}`, a.damage, ...(a.range !== null ? [translate("creature.range", locale, { n: a.range })] : []), ...(a.note ? [a.note] : [])].join(", "),
      )
      .join("; ");
  const rows: TableText[][] = [
    [uiText("gameTable.name"), own((c) => c.name)],
    [uiText("creature.tier"), labelled(creature.tier, findTier(data, creature.tier), data.texts)],
    ...(creature.swarmTier
      ? [[
          data.swarmSize === null ? uiText("creature.swarm") : uiText("creature.swarmTier", { n: data.swarmSize }),
          labelled(creature.swarmTier, findTier(data, creature.swarmTier), data.texts),
        ]]
      : []),
    [uiText("creature.hp"), creature.hp === null ? uiText("creature.noHp") : `${creature.hp}`],
    [uiText("creature.armor"), creature.armor ? own((c) => `${c.armor?.name} (${c.armor?.hp})`) : uiText("creature.none")],
    [uiText("creature.reactions"), reactions],
    [uiText("creature.morale"), labelled(creature.morale, findMorale(data, creature.morale), data.texts)],
    ...(creature.attacks.length ? [[uiText("creature.attacks"), own(attacks)]] : []),
    ...(creature.traits.length || sv.traits.length ? [[uiText("creature.traits"), own((c) => c.traits.join("; ") || NONE)]] : []),
    ...(creature.victory || sv.victory ? [[uiText("creature.victory"), own((c) => c.victory ?? NONE)]] : []),
  ];
  return {
    columns: [{ label: "creature.stats" }, { label: "gameTable.value" }],
    rows,
    empty: { key: "gameTable.empty", vars: {} },
  };
}

/** The rows of a game table from the game data (every table but the void stages and a creature's row). */
export function gameTableModel(ref: GameTableRef & { table: DataTableId }, s: ActiveSystem): GameTableModel {
  switch (ref.table) {
    case "modifiers":
      return modifiers();
    case "attributes":
      return attributes(s);
    case "body-parts":
      return bodyParts(s);
    case "weapons":
      return weapons(s, ref.of);
    case "ammunition":
      return ammunition(s);
    case "armor":
      return armor(s, ref.of);
    case "shields":
      return shields(s);
    case "abilities":
      return abilities(s, ref.of, ref.view);
    case "arcana":
      return arcanaTable(s);
  }
}

/**
 * The tables an editor can insert, each table of one part once per part in
 * the data (a weapon category, a body part, a class), in the data's order; a
 * class's abilities also in their compact view. A retired class is not
 * offered; a table of its abilities already in a page still renders.
 */
export function gameTableChoices(s: ActiveSystem): GameTableRef[] {
  const categories = s.weapons.categories?.length ? s.weapons.categories : [...new Set(s.weapons.weapons.map((w) => w.type))];
  return [
    { table: "modifiers" },
    { table: "attributes" },
    { table: "body-parts" },
    { table: "weapons" },
    ...categories.map((of): GameTableRef => ({ table: "weapons", of })),
    { table: "ammunition" },
    { table: "armor" },
    ...s.armor.bodyParts.map((of): GameTableRef => ({ table: "armor", of })),
    { table: "shields" },
    ...s.classes.names
      .filter((of) => own(s.classes.data, of)?.retired !== true)
      .flatMap((of): GameTableRef[] => [{ table: "abilities", of }, { table: "abilities", of, view: "compact" }]),
    { table: "arcana" },
    { table: "void-stages" },
  ];
}
