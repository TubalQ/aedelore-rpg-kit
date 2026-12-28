import type { Locale } from "@/lib/schemas/preferences";
import { BASE_LOCALE } from "@/lib/i18n/locales";
import type { Bestiary, Creature, CreatureMorale, CreaturesDefinition, CreatureTier } from "@/lib/schemas/system-data";
import { creatureTexts, labelIn, readerText } from "@/lib/i18n/game-texts";

// The bestiary's game values (the creatures kind of system_data): lookups and
// the check of a creature against the value bands of its threat tier. The
// tiers, their bands and the morale levels are data; nothing here knows a
// tier by name.

const DICE = /^(\d{1,2})d(\d{1,3})(?:([+-])(\d{1,3}))?$/;

/** The average roll of a dice expression ("2d6+2" is 9), or null when it is not one. */
export function diceAverage(expr: string): number | null {
  const m = DICE.exec(expr.trim());
  if (!m) return null;
  const [, count, sides, sign, mod] = m;
  const flat = mod ? (sign === "-" ? -1 : 1) * Number(mod) : 0;
  return (Number(count) * (Number(sides) + 1)) / 2 + flat;
}

export type BandField = "hp" | "armorHp" | "atk" | "damage" | "dodge" | "parry" | "toughness" | "victory";

/**
 * A value outside its tier. "warning": outside a band (HP, armor HP, ATK) or a
 * missing victory condition. "note": a value the approved bestiary sets apart
 * from its tier on purpose: a reaction that differs from the tier's typical
 * value (a fast creature dodges better), or an attack whose average damage
 * falls outside the damage band (a paralysing gaze with little damage, a
 * thrown boulder with a bonus).
 */
export interface BandIssue {
  field: BandField;
  severity: "warning" | "note";
  message: string;
  /** Index into `attacks` for an attack's ATK or damage. */
  attack?: number;
}

/** The tier with this id, or undefined. */
export function findTier(data: Pick<CreaturesDefinition, "tiers">, id: string | null): CreatureTier | undefined {
  return id === null ? undefined : data.tiers.find((t) => t.id === id);
}

/** The morale level with this id, or undefined. */
export function findMorale(data: Pick<CreaturesDefinition, "morales">, id: string): CreatureMorale | undefined {
  return data.morales.find((m) => m.id === id);
}

/** Where a creature's values fall outside the bands of its tier; empty when they all fit. */
export function creatureBandIssues(creature: Creature, tier: CreatureTier | undefined): BandIssue[] {
  if (!tier) return [];
  const issues: BandIssue[] = [];
  const inBand = (v: number, b: { min: number; max: number }) => v >= b.min && v <= b.max;

  if (tier.hp === null) {
    if (!creature.victory) {
      issues.push({ field: "victory", severity: "warning", message: `${tierName(tier)} has no HP cap: give a victory condition.` });
    }
  } else if (creature.hp === null) {
    issues.push({ field: "hp", severity: "warning", message: `HP missing; ${tierName(tier)} is ${tier.hp.min}-${tier.hp.max}.` });
  } else if (!inBand(creature.hp, tier.hp)) {
    issues.push({ field: "hp", severity: "warning", message: `HP ${creature.hp} is outside ${tierName(tier)} (${tier.hp.min}-${tier.hp.max}).` });
  }

  if (tier.armorHp && creature.armor && !inBand(creature.armor.hp, tier.armorHp)) {
    issues.push({
      field: "armorHp",
      severity: "warning",
      message: `Armor HP ${creature.armor.hp} is outside ${tierName(tier)} (${tier.armorHp.min}-${tier.armorHp.max}).`,
    });
  }

  creature.attacks.forEach((a, i) => {
    if (tier.atk !== null && a.atk !== tier.atk) {
      issues.push({ field: "atk", severity: "warning", attack: i, message: `${a.name}: ATK ${signed(a.atk)}, ${tierName(tier)} is ${signed(tier.atk)}.` });
    }
    if (tier.damage) {
      const avg = diceAverage(a.damage);
      const lo = diceAverage(tier.damage.min);
      const hi = diceAverage(tier.damage.max);
      if (avg !== null && lo !== null && hi !== null && (avg < lo || avg > hi)) {
        issues.push({
          field: "damage",
          severity: "note",
          attack: i,
          message: `${a.name}: damage ${a.damage} (avg ${avg}) is outside ${tierName(tier)} (${tier.damage.min}-${tier.damage.max}).`,
        });
      }
    }
  });

  for (const field of ["dodge", "parry", "toughness"] as const) {
    const typical = tier[field];
    const value = creature.reactions[field];
    if (typical !== null && value !== typical) {
      issues.push({ field, severity: "note", message: `${field} ${signed(value)}, typical for ${tierName(tier)} is ${signed(typical)}.` });
    }
  }
  return issues;
}

function tierName(tier: CreatureTier): string {
  return tier.labelEn || tier.id;
}

/** "+2", "-1", "+0": how ATK and reactions are written. */
export function signed(n: number): string {
  return n < 0 ? String(n) : `+${n}`;
}

const norm = (s: string): string => s.trim().toLowerCase();

/** The creature whose slug, name or Swedish name is exactly `query` (case-insensitive), or undefined. */
export function findCreature(data: Pick<CreaturesDefinition, "creatures">, query: string): Creature | undefined {
  const q = norm(query);
  return (
    data.creatures.find((c) => c.slug === q || norm(c.name) === q) ??
    data.creatures.find((c) => !!c.nameSv?.trim() && norm(c.nameSv) === q)
  );
}

/**
 * A creature with its texts in one language: in Swedish, each text that has a
 * Swedish twin (nameSv, armor.nameSv, an attack's nameSv and noteSv,
 * victorySv) shows it, and a blank or missing one shows the English text. The
 * traits are one list: traitsSv replaces them whole or not at all, never one
 * trait at a time. In a further language each text has its translation in the
 * bestiary's `texts`, or shows in English. The values (tier, HP, ATK) are the
 * same in all.
 */
export function localizeCreature(c: Creature, locale: Locale, { texts }: Pick<Bestiary, "texts">): Creature {
  if (locale === BASE_LOCALE) return c;
  const shown = creatureTexts(c, readerText(texts, locale));
  if (locale !== "sv") return shown;
  const traitsSv = c.traitsSv?.filter((t) => t.trim());
  return { ...shown, traits: traitsSv?.length ? traitsSv : c.traits };
}

/** What a threat tier or a morale level is called in the reader's language; its id when the bestiary has no such entry. */
export function creatureLevelLabel(entry: CreatureTier | CreatureMorale | undefined, id: string, locale: Locale, { texts }: Pick<Bestiary, "texts">): string {
  return labelIn(texts, id, entry, locale);
}

/**
 * What the Swedish texts of a creature leave out, for the editor: a Swedish
 * trait list with another number of traits than the English one (it replaces
 * the English list whole, so a trait missing there is missing in Swedish).
 */
export function creatureSvIssues(c: Creature): string[] {
  const sv = c.traitsSv?.length ?? 0;
  return sv > 0 && sv !== c.traits.length
    ? [`Swedish traits: ${sv} of them, the English list has ${c.traits.length}. Swedish readers see only the Swedish list.`]
    : [];
}

/** The creature with exactly this slug, or undefined. */
export function creatureBySlug(data: Pick<CreaturesDefinition, "creatures">, slug: string): Creature | undefined {
  return data.creatures.find((c) => c.slug === slug);
}

/** The creature a wiki page shows, when the page is in the bestiary's book. */
export function creatureForPage(data: CreaturesDefinition, bookSlug: string, pageSlug: string): Creature | undefined {
  if (!data.wiki.book || data.wiki.book !== bookSlug) return undefined;
  return creatureBySlug(data, pageSlug);
}

/**
 * What blocks saving, said before the server refuses it: an empty or repeated
 * tier id, morale id or creature slug, and a creature whose tier, swarm tier
 * or morale names an id the document does not define.
 */
export function creatureProblems(value: CreaturesDefinition): string[] {
  const problems: string[] = [];
  const twice = (ids: string[], what: string, key: string) => {
    const seen = new Set<string>();
    for (const id of ids) {
      if (!id.trim()) problems.push(`A ${what} has no ${key}.`);
      else if (seen.has(id)) problems.push(`The ${what} "${id}" is listed twice.`);
      seen.add(id);
    }
  };
  twice(value.tiers.map((t) => t.id), "tier", "ID");
  twice(value.morales.map((m) => m.id), "morale level", "ID");
  twice(value.creatures.map((c) => c.slug), "creature", "slug");
  const tierIds = new Set(value.tiers.map((t) => t.id));
  const moraleIds = new Set(value.morales.map((m) => m.id));
  for (const c of value.creatures) {
    if (!tierIds.has(c.tier)) problems.push(`${c.name}: tier "${c.tier}" is not one of the tiers.`);
    if (c.swarmTier !== null && !tierIds.has(c.swarmTier)) problems.push(`${c.name}: swarm tier "${c.swarmTier}" is not one of the tiers.`);
    if (!moraleIds.has(c.morale)) problems.push(`${c.name}: morale "${c.morale}" is not one of the morale levels.`);
  }
  return [...new Set(problems)];
}

/**
 * The ids an edit renamed in place: the list kept its length, and an id that
 * was there once became one that was not there before.
 */
function renamedIds(before: readonly { id: string }[], after: readonly { id: string }[]): Map<string, string> {
  const renamed = new Map<string, string>();
  if (before.length !== after.length) return renamed;
  const old = before.map((e) => e.id);
  before.forEach((b, i) => {
    const next = after[i].id;
    if (next !== b.id && !old.includes(next) && old.indexOf(b.id) === old.lastIndexOf(b.id)) renamed.set(b.id, next);
  });
  return renamed;
}

/** The document with new tiers; a tier whose id was renamed takes its creatures along. */
export function withTiers(data: CreaturesDefinition, tiers: CreatureTier[]): CreaturesDefinition {
  const renamed = renamedIds(data.tiers, tiers);
  if (!renamed.size) return { ...data, tiers };
  const follow = (id: string) => renamed.get(id) ?? id;
  return {
    ...data,
    tiers,
    creatures: data.creatures.map((c) => ({ ...c, tier: follow(c.tier), swarmTier: c.swarmTier === null ? null : follow(c.swarmTier) })),
  };
}

/** The document with new morale levels; a level whose id was renamed takes its creatures along. */
export function withMorales(data: CreaturesDefinition, morales: CreatureMorale[]): CreaturesDefinition {
  const renamed = renamedIds(data.morales, morales);
  if (!renamed.size) return { ...data, morales };
  return { ...data, morales, creatures: data.creatures.map((c) => ({ ...c, morale: renamed.get(c.morale) ?? c.morale })) };
}
