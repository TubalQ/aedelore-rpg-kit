import type { Locale } from "@/stores/locale-store";
import { activeTexts, getSystem } from "@/systems/runtime";
import { labelIn, readerText, type GameTextKind, type TextOf } from "@/lib/i18n/game-texts";
import { abilityAttributes } from "@/lib/domain/attributes";
import { formatStatBonus, parseStatBonus, raisingBonuses } from "@/lib/domain/rule-bonuses";
import type { AttributesDefinition, BonusList, StatBonus } from "@/systems/types";

/** An entry of a data record by its own key ("constructor" is not an attribute). */
function ownEntry<T>(record: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

// The names the reader sees are data (rule 9): an entry's labelSv/labelEn in
// the game data, set in /system-admin, and the entry's own name without one.
// Races, classes and religions carry them on the entry, attributes and skills
// too, body parts in the armor kind's bodyPartLabels. Every other language is
// looked up by the English one (game-texts.ts).
const label = (kind: GameTextKind, name: string, entry: { labelSv?: string; labelEn?: string } | undefined, locale: Locale): string =>
  labelIn(activeTexts(kind), name, entry, locale);

/** Gives any other text of a kind in the reader's language: the English one, with its Swedish twin when the data has one. */
export const gameText = (kind: GameTextKind, locale: Locale): TextOf => readerText(activeTexts(kind), locale);

// Kanoniskt statnamn ur godtycklig inmatning: matchar case-okänsligt mot både
// kanoniska namn och sv/en-etiketter. Historiska utrustningsbonusar skrevs som
// fritext ("styrka", "STR-varianter" osv.) och räknades aldrig eftersom
// bonus-beräkningen jämför exakt sträng - via den här slår redan tilldelade
// föremål igenom i builden också.
// Namnen och etiketterna läses ur speldatan (attributes-kinden), inte ur
// en ordbok i koden, så att ett namnbyte i datan följer med. Uppslaget byggs en
// gång per attributes-objekt: ett nytt system (setSystem) ger ett nytt.
const statNameLookups = new WeakMap<AttributesDefinition, Map<string, string>>();

function statNameLookup(): Map<string, string> {
  const defs = getSystem().attributes;
  const cached = statNameLookups.get(defs);
  if (cached) return cached;
  const map = new Map<string, string>();
  const add = (key: string | undefined, canonical: string): void => {
    const k = key?.trim().toLowerCase();
    if (k && !map.has(k)) map.set(k, canonical);
  };
  // Nyckeln i datan är det kanoniska namnet (karaktärsdatan keyar på den).
  const entries = [...Object.entries(defs.attributes), ...Object.entries(defs.skills)];
  // Kanoniska namn först, så att en etikett aldrig tar över ett annat namn.
  for (const [name] of entries) add(name, name);
  for (const [name, e] of entries) {
    add(e.labelSv, name);
    add(e.labelEn, name);
  }
  statNameLookups.set(defs, map);
  return map;
}

export function normalizeStatName(raw: string): string | null {
  return statNameLookup().get(raw.trim().toLowerCase()) ?? null;
}

export function tAttr(name: string, locale: Locale): string {
  return label("attributes", name, ownEntry(getSystem().attributes.attributes, name), locale);
}

/** A weapon's `ability` in the reader's language: "Strength/Dexterity" reads "Styrka / Smidighet". */
export function tAbility(ability: string, locale: Locale): string {
  return abilityAttributes(ability).map((a) => tAttr(a, locale)).join(" / ");
}

export function tSkill(name: string, locale: Locale): string {
  return label("attributes", name, ownEntry(getSystem().attributes.skills, name), locale);
}

export function tRace(name: string, locale: Locale): string {
  return label("races", name, ownEntry(getSystem().races.data, name), locale);
}

/** A race named in free data (a shop merchant's race) in the reader's language, or null when it is not one of the game's races. */
export function tRaceIfKnown(name: string, locale: Locale): string | null {
  const entry = ownEntry(getSystem().races.data, name);
  return entry ? label("races", name, entry, locale) : null;
}

export function tClass(name: string, locale: Locale): string {
  return label("classes", name, ownEntry(getSystem().classes.data, name), locale);
}

export function tReligion(name: string, locale: Locale): string {
  return label("religions", name, ownEntry(getSystem().religions.data, name), locale);
}

/**
 * A body part ("head") in the reader's language. An armor row without the
 * labels (one saved by a version from before them) reads the bundled seed's,
 * filled in by the server loader (src/systems/load.ts), as the wear slots are.
 */
export function tBodyPart(name: string, locale: Locale): string {
  const labels = getSystem().armor.bodyPartLabels ?? {};
  return label("armor", name, ownEntry(labels, name), locale);
}

/**
 * A weapon's category or subtype in the lists of the app, where Swedish and
 * English show the name as the data has it (the wiki's tables use its labels).
 */
export function tWeaponType(name: string, locale: Locale): string {
  if (locale === "sv" || locale === "en") return name;
  return label("weapons", name, ownEntry(getSystem().weapons.typeLabels ?? {}, name), locale);
}

/** An armor's weight in the sheet's list, where Swedish and English show it as the data has it, as tWeaponType does. */
export function tArmorWeight(name: string, locale: Locale): string {
  if (locale === "sv" || locale === "en") return name;
  return label("armor", name, ownEntry(getSystem().armor.weightLabels ?? {}, name), locale);
}

/** A stat bonus with the stat in the player's language: "+1 Styrka". */
export function tStatBonus(bonus: StatBonus, locale: Locale): string {
  const canonical = normalizeStatName(bonus.stat);
  if (!canonical) return formatStatBonus(bonus);
  const label = ownEntry(getSystem().attributes.attributes, canonical) ? tAttr(canonical, locale) : tSkill(canonical, locale);
  return formatStatBonus({ stat: label, value: bonus.value });
}

/**
 * The bonuses of a race, class or religion that raise a stat, in the player's
 * language: "+2 Styrka, +1 Smyg". The ones the sheet and the creation wizard list.
 */
export function tRaisingBonuses(list: BonusList | undefined, locale: Locale): string {
  return raisingBonuses(list).map((b) => tStatBonus(b, locale)).join(", ");
}

/**
 * A bonus line such as "+1 Strength" or "-2 Stealth" with the stat in the
 * player's language. Lines that are not a stat bonus come back as they are.
 */
export function tBonus(line: string, locale: Locale): string {
  const bonus = parseStatBonus(line);
  return bonus ? tStatBonus({ stat: bonus.name, value: bonus.value }, locale) : line;
}
