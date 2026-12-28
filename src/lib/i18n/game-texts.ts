import type { Locale } from "@/lib/schemas/preferences";
import type { Creature, CreaturesDefinition } from "@/lib/schemas/system-data";
import type { GameSystem, LandingConfig, PotionData, SpellData, VoidStageData } from "@/systems/types";

// The game data's texts in a further language than English and Swedish.
// Swedish sits beside the English in the data (`labelSv`, `nameSv` ...); every
// other language is a list per kind from the English text to the translated
// one (system_data_translations). It is looked up by the English text, so a
// text that has changed since shows in English, never an outdated translation.
//
// This file is the one place that says which texts those are: the app shows
// them through it, the import (lib/translations/import-command.ts) checks a
// file against it, and the translation tooling lists them with it.
// The tool loads it with plain Node, so it imports types only.
//
// Only what a reader sees goes through here. Rules, keys and saved characters
// read the English data.

/** One kind's texts: per language, from the English text to the translated one. */
export type KindTexts = Readonly<Partial<Record<Locale, Readonly<Record<string, string>>>>>;
export type GameTextKind = keyof KindData;
/** Every kind's texts in the languages the data has no fields for. */
export type GameTexts = Readonly<Partial<Record<GameTextKind, KindTexts>>>;

/** The game data by kind, the creatures too, which are kept out of GameSystem. */
export type KindData = Omit<GameSystem, "id" | "name" | "texts"> & { readonly creatures: CreaturesDefinition };

/** Gives a text of the data back as it should be: the English one, with its Swedish twin when the data has one. */
export type TextOf = <T extends string | null>(english: T, swedish?: string) => T | string;

/** An English text in `locale`, or the English one when there is no translation of it. */
export function textIn<T extends string | null>(texts: KindTexts | undefined, english: T, locale: Locale): T | string {
  const own = texts?.[locale];
  return own && english !== null && Object.hasOwn(own, english) ? own[english] : english;
}

/** The reader's version of a text: the Swedish twin for Swedish, else the translation, else the English. */
export const readerText =
  (texts: KindTexts | undefined, locale: Locale): TextOf =>
  (english, swedish) =>
    locale === "sv" ? (swedish?.trim() ? swedish : english) : textIn(texts, english, locale);

interface Labels {
  readonly labelSv?: string;
  readonly labelEn?: string;
}

/** What an entry is called in English: its label, else its name. */
export const englishLabel = (name: string, entry: Labels | undefined): string => (entry?.labelEn?.trim() ? entry.labelEn : name);

/** What an entry is called in the reader's language. Without a Swedish label its name shows in Swedish. */
export function labelIn(texts: KindTexts | undefined, name: string, entry: Labels | undefined, locale: Locale): string {
  if (locale === "sv") return entry?.labelSv?.trim() ? entry.labelSv : name;
  return textIn(texts, englishLabel(name, entry), locale);
}

/** A creature with each of its own texts put through `text`. */
export function creatureTexts(c: Creature, text: TextOf): Creature {
  return {
    ...c,
    name: text(c.name, c.nameSv),
    armor: c.armor && { ...c.armor, name: text(c.armor.name, c.armor.nameSv) },
    attacks: c.attacks.map((a) => ({ ...a, name: text(a.name, a.nameSv), note: text(a.note, a.noteSv) })),
    traits: c.traits.map((t, i) => text(t, c.traitsSv?.length === c.traits.length ? c.traitsSv[i] : undefined)),
    victory: text(c.victory, c.victorySv),
  };
}

/** A Void stage's texts put through `text`; its name is a label (labelIn). */
export function voidStageTexts(s: VoidStageData, text: TextOf): Record<"description" | "boon" | "abilityName" | "ability" | "price", string> {
  return {
    description: text(s.description, s.descriptionSv),
    boon: text(s.boon, s.boonSv),
    abilityName: text(s.abilityName, s.abilityNameSv),
    ability: text(s.ability, s.abilitySv),
    price: text(s.price, s.priceSv),
  };
}

/** An ability's texts put through `text`. Its name is a name, the same in every language; no text has a Swedish twin. */
export function spellTexts(s: SpellData, text: TextOf): SpellData {
  return { ...s, check: text(s.check), damage: text(s.damage), desc: text(s.desc) };
}

export const potionEffectText = (p: Pick<PotionData, "effect" | "effectSv">, text: TextOf): string => text(p.effect, p.effectSv);

/** The landing's fields that are texts. The others are addresses, file names, slugs, numbers and the brand letter. */
const LANDING_TEXTS = new Set([
  "chapter", "closing", "desc", "description", "footer", "heading", "intro", "label", "line", "name", "other", "overline", "quote", "scrollHint", "text", "title",
]);

/** The landing with each of its texts, at any depth, put through `text`. */
export function landingTexts<T>(value: T, text: TextOf): T {
  if (Array.isArray(value)) return value.map((item) => landingTexts(item, text)) as T;
  if (value === null || typeof value !== "object") return value;
  const twins = new Map(Object.entries(value));
  return Object.fromEntries(
    Object.entries(value).map(([key, own]) => {
      if (typeof own !== "string" || !LANDING_TEXTS.has(key)) return [key, landingTexts(own, text)];
      const twin = twins.get(`${key}Sv`);
      return [key, text(own, typeof twin === "string" ? twin : undefined)];
    }),
  ) as T;
}

/** Puts each text of a kind that a reader sees through `text`. A new kind must say here what it has. */
const VISIT: { [K in GameTextKind]: (data: KindData[K], text: TextOf) => void } = {
  races: (d, text) => named(d.data, text),
  classes: (d, text) => named(d.data, text),
  religions: (d, text) => {
    named(d.data, text);
    for (const r of Object.values(d.data)) text(r.deity);
  },
  weapons: (d, text) => {
    const labels = d.typeLabels ?? {};
    named({ ...Object.fromEntries([...(d.categories ?? []), ...d.weapons.flatMap((w) => [w.type, w.subtype])].map((type) => [type, {}])), ...labels }, text);
  },
  armor: (d, text) => {
    named({ ...Object.fromEntries(d.bodyParts.map((part) => [part, {}])), ...d.bodyPartLabels }, text);
    named({ ...Object.fromEntries(d.armor.map((a) => [a.type, {}])), ...d.weightLabels }, text);
    for (const s of d.wearSlots ?? []) label(s.name, s, text);
    for (const piece of [...d.armor, ...d.shields]) text(piece.disadvantage);
  },
  spells: (d, text) => Object.values(d).flat().forEach((s) => spellTexts(s, text)),
  // The trigger is a spell and the attack a weapon: names, which stay.
  transforms: (d, text) => {
    for (const t of Object.values(d)) for (const form of Object.values(t.forms)) text(form.name);
  },
  attributes: (d, text) => {
    named(d.attributes, text);
    named(d.skills, text);
    for (const a of Object.values(d.attributes)) text(a.description);
  },
  theme: (d, text) => {
    for (const t of [d.description, d.tagline, d.hero?.eyebrow]) if (t) text(t);
  },
  landing: (d: LandingConfig, text) => void landingTexts(d, text),
  palettes: (d, text) => {
    for (const p of Object.values(d)) {
      text(p.label);
      text(p.description, p.descriptionSv);
    }
  },
  voidCorruption: (d, text) => {
    for (const s of d.stages) {
      label(s.name, s, text);
      voidStageTexts(s, text);
    }
  },
  rules: (d, text) => {
    for (const r of [d.rest?.short, d.rest?.long]) if (r?.note) text(r.note, r.noteSv);
    for (const m of d.shop?.merchants ?? []) text(m.lineEn, m.lineSv);
  },
  potions: (d, text) => {
    for (const p of d.potions) {
      label(p.name, p, text);
      potionEffectText(p, text);
    }
  },
  creatures: (d, text) => {
    for (const t of [...d.tiers, ...d.morales]) label(t.id, t, text);
    for (const c of d.creatures) creatureTexts(c, text);
    // The words a bestiary page's stat row is placed after (lib/wiki/creature-stats.ts).
    text(d.wiki.after, d.wiki.afterSv);
  },
};

export const GAME_TEXT_KINDS = Object.keys(VISIT) as readonly GameTextKind[];
export const isGameTextKind = (kind: string): kind is GameTextKind => Object.hasOwn(VISIT, kind);

function label(name: string, entry: Labels, text: TextOf): void {
  text(englishLabel(name, entry), entry.labelSv);
}

function named(entries: Readonly<Record<string, Labels>>, text: TextOf): void {
  for (const [name, entry] of Object.entries(entries)) label(name, entry, text);
}

/** Words, not a number, a dice roll ("2/D10") or nothing at all. */
const hasWords = (text: string): boolean => /\p{L}{2}/u.test(text);

/** The texts of a kind that can be translated, each once, with its Swedish twin when it has one. */
export function translatableTexts<K extends GameTextKind>(kind: K, data: KindData[K]): Map<string, string | undefined> {
  const found = new Map<string, string | undefined>();
  VISIT[kind](data, (english, swedish) => {
    if (english !== null && hasWords(english)) found.set(english, found.get(english) ?? (swedish?.trim() ? swedish : undefined));
    return english;
  });
  return found;
}

/** Kinds only the server shows, so a page does not carry their texts (the bestiary comes with /api/creatures). */
const SERVER_ONLY: ReadonlySet<string> = new Set<GameTextKind>(["creatures", "landing", "theme"]);

/** What the browser gets of the texts: one language, for the kinds it shows. */
export function browserTexts(texts: GameTexts | undefined, locale: Locale): GameTexts {
  return Object.fromEntries(
    Object.entries(texts ?? {}).flatMap(([kind, byLocale]) => {
      const own = byLocale[locale];
      return own && !SERVER_ONLY.has(kind) ? [[kind, { [locale]: own }]] : [];
    }),
  );
}

/** `older` with the languages of `newer` laid over it. */
export function mergeTexts(older: GameTexts | undefined, newer: GameTexts | undefined): GameTexts {
  const merged: Record<string, KindTexts> = { ...older };
  for (const [kind, byLocale] of Object.entries(newer ?? {})) merged[kind] = { ...merged[kind], ...byLocale };
  return merged;
}
