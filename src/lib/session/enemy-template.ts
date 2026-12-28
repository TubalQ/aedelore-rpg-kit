import { newEnemy, type EncounterEnemy } from "@/lib/schemas/session";
import { STASH_ENEMY_KEYS, StashEnemySchema, type StashEnemy } from "@/lib/schemas/stash";
import type { Bestiary, Creature } from "@/lib/schemas/system-data";
import { creatureLevelLabel, findMorale, findTier, localizeCreature, signed } from "@/lib/domain/creatures";
import { TRANSLATED_LOCALES } from "@/lib/i18n/locales";
import { translate, type TranslationKey } from "@/lib/i18n";
import type { Locale } from "@/stores/locale-store";

// Enemies made from a template: a campaign's enemy template in the
// stash, or a creature in the system's bestiary. Each copy is the DM's own
// enemy from then on; it only remembers its source, so a planned encounter can
// offer to update the copies when the source changes.

/**
 * Where a copy came from: a stash template (templateId) or a bestiary creature
 * (its slug and the revision of its stat row), and when.
 */
export type EnemySource =
  | { templateId: number; templateAt: string | null }
  | { creature: string; creatureRev: string | null; templateAt: string | null };

/** What an update writes on a copy besides the template's fields: the source's time and, for a creature, its revision. */
export type SourceStamp = { templateAt: string | null; creatureRev?: string };

/** A short, stable hash of a string (53 bits, base 36). */
function hash(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/**
 * The revision of a creature's stat row: a hash of the fields a copy is made
 * from, in no language. It changes when that creature changes in the
 * bestiary, and not when another creature, a label or the reader's language
 * does, so a copy can tell whether its own creature changed. The Swedish
 * texts (nameSv and the others) are not part of it: loading or correcting
 * them does not ask every planned encounter to update.
 */
export function creatureRevision(creature: Creature): string {
  const { name, tier, swarmTier, hp, armor, attacks, reactions: r, traits, morale, victory } = creature;
  return hash(
    JSON.stringify([
      name,
      tier,
      swarmTier,
      hp,
      armor ? [armor.name, armor.hp] : null,
      attacks.map((a) => [a.name, a.atk, a.damage, a.range, a.note]),
      [r.dodge, r.parry, r.toughness, r.block],
      traits,
      morale,
      victory,
    ]),
  );
}

/** The translation function and language the bestiary's notes are written in. */
export type EnemyTextContext = {
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
  locale: Locale;
};

/** The text context of one language. */
export function enemyText(locale: Locale): EnemyTextContext {
  return { t: (key, vars) => translate(key, locale, vars), locale };
}

const NUMBERED = /^(.*\S)\s+(\d+)$/;
const norm = (s: string): string => s.trim().toLowerCase();

/** A copy's name split into the template's name and its number ("Guard 2" is Guard and 2). */
export function splitEnemyNumber(name: string): { base: string; n: number | null } {
  const m = NUMBERED.exec(name.trim());
  return m ? { base: m[1], n: Number(m[2]) } : { base: name.trim(), n: null };
}

/** An enemy as the numbering sees it: its name and, for a bestiary copy, its creature. */
export type NamedEnemy = { name: string; creature?: string | null; templateId?: number | null };

/**
 * The names `count` new enemies called `base` get in an encounter that already
 * has `existing`: a lone enemy gets no number, several new
 * ones are numbered from 1, and with enemies of that name already there the
 * new ones continue after them. An existing enemy keeps its name (an
 * unnumbered one stays unnumbered), and the new numbers count both the
 * numbered and the unnumbered ones, so "Guard, Guard" goes on with 3.
 * Copies of a bestiary `creature` count by its slug too, whatever language
 * their names are in: "Varg" after "Wolf 1, Wolf 2" is "Varg 3".
 */
export function nextEnemyNames(base: string, count: number, existing: readonly NamedEnemy[], creature?: string): string[] {
  const name = base.trim();
  const key = norm(name);
  let same = 0;
  let highest = 0;
  for (const e of existing) {
    if (norm(e.name) === key) {
      same += 1;
      continue;
    }
    const m = NUMBERED.exec(e.name.trim());
    const copy = creature !== undefined && !e.templateId && e.creature === creature;
    if ((m && norm(m[1]) === key) || copy) {
      same += 1;
      if (m) highest = Math.max(highest, Number(m[2]));
    }
  }
  if (same === 0 && count === 1) return [name];
  const start = same === 0 ? 1 : Math.max(highest, same) + 1;
  return Array.from({ length: count }, (_, i) => `${name} ${start + i}`);
}

function sourceFields(source: EnemySource | undefined): Partial<EncounterEnemy> {
  if (!source) return {};
  return "templateId" in source
    ? { templateId: source.templateId, templateAt: source.templateAt }
    : { creature: source.creature, creatureRev: source.creatureRev, templateAt: source.templateAt };
}

/** `count` copies of a template for an encounter with `existing` enemies: full HP, fighting, numbered names. */
export function enemyFromTemplate(
  template: StashEnemy,
  opts: { count: number; existing: readonly NamedEnemy[]; source?: EnemySource },
): EncounterEnemy[] {
  const source = sourceFields(opts.source);
  const creature = opts.source && "creature" in opts.source ? opts.source.creature : undefined;
  return nextEnemyNames(template.name, opts.count, opts.existing, creature).map((name) =>
    newEnemy({ ...template, ...source, name, hp: template.maxHp, status: "fighting" }),
  );
}

/**
 * The template fields of an enemy (for "Save as template"), its name without
 * a copy's number, or null for an enemy without a name.
 */
export function enemyToTemplate(enemy: EncounterEnemy): StashEnemy | null {
  const fields = Object.fromEntries(STASH_ENEMY_KEYS.map((k) => [k, enemy[k]]));
  const parsed = StashEnemySchema.safeParse({ ...fields, name: splitEnemyNumber(enemy.name).base });
  return parsed.success ? parsed.data : null;
}

/**
 * A bestiary creature as an enemy template, its labels and its own texts
 * (name, armor, attacks, traits, victory; English where one is
 * missing) in the reader's language. The copy keeps that language: no
 * language is stored on it. Role is the threat tier, disposition is left to
 * the DM, the first attack fills weapon, ATK and damage, and the rest of the
 * stat row (other attacks, reactions, morale, traits, the victory condition)
 * goes in the notes. A creature without an HP cap gets max HP 0. With `count` copies at
 * or above the swarm size, a creature with a swarm tier gets a line about it;
 * its values stay those of its own tier.
 */
export function creatureToEnemyTemplate(
  stored: Creature,
  data: Pick<Bestiary, "tiers" | "morales" | "swarmSize" | "texts">,
  text: EnemyTextContext,
  opts: { count?: number } = {},
): StashEnemy {
  const { t, locale } = text;
  const creature = localizeCreature(stored, locale, data);
  // A level with a name in only one of Swedish and English goes by that one.
  const label = (entry: Parameters<typeof creatureLevelLabel>[0], id: string): string =>
    creatureLevelLabel(entry, entry?.labelEn?.trim() || entry?.labelSv?.trim() || id, locale, data);
  const [first, ...rest] = creature.attacks;
  const r = creature.reactions;
  const notes: string[] = [];
  if (creature.hp === null) notes.push(`${t("creature.hp")}: ${t("creature.noHp")}`);
  for (const a of rest) {
    const range = a.range !== null ? `, ${t("creature.range", { n: a.range })}` : "";
    notes.push(`${a.name}: ${t("sessionCard.encounter.enemyAtk")} ${signed(a.atk)}, ${t("sessionCard.encounter.enemyDmg")} ${a.damage}${range}${a.note ? ` (${a.note})` : ""}`);
  }
  if (first?.range !== null && first?.range !== undefined) notes.push(`${first.name}: ${t("creature.range", { n: first.range })}`);
  if (first?.note) notes.push(`${first.name}: ${first.note}`);
  const block = r.block === null ? t("creature.noShield") : signed(r.block);
  notes.push(
    `${t("creature.reactions")}: ${t("creature.dodge")} ${signed(r.dodge)}, ${t("creature.parry")} ${signed(r.parry)}, ${t("creature.toughness")} ${signed(r.toughness)}, ${t("creature.block")} ${block}`,
  );
  if (creature.morale) notes.push(`${t("creature.morale")}: ${label(findMorale(data, creature.morale), creature.morale)}`);
  if (creature.traits.length > 0) notes.push(`${t("creature.traits")}: ${creature.traits.join("; ")}`);
  if (creature.victory) notes.push(`${t("creature.victory")}: ${creature.victory}`);
  const swarm = creature.swarmTier;
  if (swarm !== null && data.swarmSize !== null && (opts.count ?? 0) >= data.swarmSize) {
    notes.push(`${t("creature.swarmTier", { n: data.swarmSize })}: ${label(findTier(data, swarm), swarm)}`);
  }
  return {
    name: creature.name,
    maxHp: creature.hp ?? 0,
    role: creature.tier ? label(findTier(data, creature.tier), creature.tier) : "",
    disposition: "",
    armor: creature.armor ? `${creature.armor.name} (${creature.armor.hp} ${t("creature.hp")})` : "",
    weapon: first?.name ?? "",
    atkBonus: first ? signed(first.atk) : "",
    dmg: first?.damage ?? "",
    notes: notes.join("\n"),
  };
}

/** Whether a copy is still the template, its number aside. */
function sameAsTemplate(enemy: EncounterEnemy, template: StashEnemy): boolean {
  return STASH_ENEMY_KEYS.every((k) =>
    k === "name" ? norm(enemy.name) === norm(template.name) || norm(splitEnemyNumber(enemy.name).base) === norm(template.name) : enemy[k] === template[k],
  );
}

const time = (iso: string | null | undefined): number | null => {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
};

/**
 * Whether the source of a copy changed after the copy was made and now says
 * something else: the source's time of change (`sourceAt`) is after the
 * copy's templateAt, and its fields differ from the copy's. A copy without a
 * time counts as made before any change. A source without a time has not
 * changed. Bestiary copies go by creatureChanged instead.
 */
export function templateChanged(enemy: EncounterEnemy, template: StashEnemy, sourceAt: string | null): boolean {
  const changedAt = time(sourceAt);
  if (changedAt === null) return false;
  const copiedAt = time(enemy.templateAt);
  if (copiedAt !== null && changedAt <= copiedAt) return false;
  return !sameAsTemplate(enemy, template);
}

/** The copy's name with the template's new name: the number stays. */
function renamedCopy(name: string, template: StashEnemy): string {
  if (norm(name) === norm(template.name)) return name;
  const { n } = splitEnemyNumber(name);
  return n === null ? template.name : `${template.name} ${n}`;
}

/**
 * The enemies with every copy that `isCopy` picks updated from the template
 * (or from the template for that copy: a bestiary copy keeps its language):
 * its fields, the number in the name kept, full HP and the source's new time
 * (and a creature's new revision).
 */
export function updateFromTemplate(
  enemies: readonly EncounterEnemy[],
  isCopy: (enemy: EncounterEnemy) => boolean,
  template: StashEnemy | ((copy: EncounterEnemy) => StashEnemy),
  stamp: SourceStamp,
): EncounterEnemy[] {
  return enemies.map((e) => {
    if (!isCopy(e)) return e;
    const from = typeof template === "function" ? template(e) : template;
    return { ...e, ...from, ...stamp, name: renamedCopy(e.name, from), hp: from.maxHp };
  });
}

/**
 * The language a bestiary copy is in, read from its name with or without the
 * number: a copy named with the creature's own Swedish name is Swedish, one
 * with its Spanish name Spanish, every other copy (the English name, a
 * creature without a name of its own in the language, a copy the DM renamed)
 * is English. Who updates it does not matter.
 */
export function creatureCopyLocale(creature: Creature, copyName: string, data: Pick<Bestiary, "texts">): Locale {
  const names = [norm(copyName), norm(splitEnemyNumber(copyName).base)];
  if (names.includes(norm(creature.name))) return "en";
  return (["sv", ...TRANSLATED_LOCALES] as const).find((l) => names.includes(norm(localizeCreature(creature, l, data).name))) ?? "en";
}

/**
 * A bestiary creature as the source of `count` copies in an encounter: its
 * template in `locale`, its revision, and the template for each copy in the
 * copy's own language (creatureCopyLocale), so an update keeps a copy made
 * in Swedish Swedish and one made in English English, whoever updates it.
 * `localeFor` names that language: in the browser, its dictionary must have
 * loaded before `templateFor` is asked (ChangedSource.locales).
 */
export function creatureSource(
  creature: Creature,
  data: Pick<Bestiary, "tiers" | "morales" | "swarmSize" | "texts">,
  locale: Locale,
  count: number,
): { data: StashEnemy; rev: string; templateFor: (copy: EncounterEnemy) => StashEnemy; localeFor: (copy: EncounterEnemy) => Locale } {
  const inLocale = (l: Locale): StashEnemy => creatureToEnemyTemplate(creature, data, enemyText(l), { count });
  const own = inLocale(locale);
  const localeFor = (copy: EncounterEnemy): Locale => creatureCopyLocale(creature, copy.name, data);
  return {
    data: own,
    rev: creatureRevision(creature),
    templateFor: (copy) => {
      const l = localeFor(copy);
      return l === locale ? own : inLocale(l);
    },
    localeFor,
  };
}

/**
 * `count` copies of a bestiary creature for an encounter with `existing`
 * enemies. The swarm line counts the creature's copies already there too.
 */
export function enemiesFromCreature(
  creature: Creature,
  data: Pick<Bestiary, "tiers" | "morales" | "swarmSize" | "texts">,
  text: EnemyTextContext,
  opts: { count: number; existing: readonly EncounterEnemy[]; at: string | null },
): EncounterEnemy[] {
  const total = opts.count + opts.existing.filter((e) => !e.templateId && e.creature === creature.slug).length;
  const template = creatureToEnemyTemplate(creature, data, text, { count: total });
  const source = { creature: creature.slug, creatureRev: creatureRevision(creature), templateAt: opts.at };
  return enemyFromTemplate(template, { count: opts.count, existing: opts.existing, source });
}

/** A source of copies in one encounter that changed since they were made. */
export type ChangedSource = {
  key: string;
  /** The source's name now. */
  name: string;
  count: number;
  template: StashEnemy;
  /** The template a copy is updated from (the same one for all, but a bestiary copy keeps its language). */
  templateFor: (copy: EncounterEnemy) => StashEnemy;
  /**
   * The languages templateFor writes the copies' labels in (each bestiary
   * copy's own; none for a stash template, whose texts are the DM's). The
   * browser holds only the dictionaries it has loaded, so these must load
   * before an update, or the labels come out in another language.
   */
  locales: Locale[];
  stamp: SourceStamp;
  isCopy: (enemy: EncounterEnemy) => boolean;
};

/** Where the sources of copies are read from; null for one that is gone (a deleted template, an unknown slug). */
export type SourceLookup = {
  template: (id: number) => { data: StashEnemy; updatedAt: string } | null;
  /**
   * The creature as a template for `count` copies of it, and its revision now
   * (creatureRevision); `templateFor` gives a copy its template in its own
   * language (creatureSource).
   */
  creature: (
    slug: string,
    count: number,
  ) => { data: StashEnemy; rev: string; templateFor?: (copy: EncounterEnemy) => StashEnemy; localeFor?: (copy: EncounterEnemy) => Locale } | null;
  creaturesAt: string | null;
};

/**
 * Whether a bestiary copy's creature changed since the copy was made: the
 * revision it was made from is not the creature's revision now. A copy
 * without a revision cannot tell and asks nothing.
 */
export function creatureChanged(enemy: EncounterEnemy, rev: string): boolean {
  return typeof enemy.creatureRev === "string" && enemy.creatureRev !== "" && enemy.creatureRev !== rev;
}

type SourceGroup = {
  isCopy: (e: EncounterEnemy) => boolean;
  copies: EncounterEnemy[];
  /** The source now and whether it changed for any of the copies; null for a source that is gone. */
  resolve: (
    copies: readonly EncounterEnemy[],
  ) => { data: StashEnemy; templateFor?: (copy: EncounterEnemy) => StashEnemy; locales: Locale[]; stamp: SourceStamp; changed: boolean } | null;
};

function templateGroup(id: number, lookup: SourceLookup): SourceGroup {
  return {
    isCopy: (x) => x.templateId === id,
    copies: [],
    resolve: (copies) => {
      const t = lookup.template(id);
      if (!t) return null;
      return { data: t.data, locales: [], stamp: { templateAt: t.updatedAt }, changed: copies.some((c) => templateChanged(c, t.data, t.updatedAt)) };
    },
  };
}

function creatureGroup(slug: string, lookup: SourceLookup): SourceGroup {
  return {
    isCopy: (x) => !x.templateId && x.creature === slug,
    copies: [],
    resolve: (copies) => {
      const c = lookup.creature(slug, copies.length);
      if (!c) return null;
      return {
        data: c.data,
        templateFor: c.templateFor,
        locales: c.localeFor ? [...new Set(copies.map(c.localeFor))] : [],
        stamp: { templateAt: lookup.creaturesAt, creatureRev: c.rev },
        changed: copies.some((e) => creatureChanged(e, c.rev)),
      };
    },
  };
}

/**
 * The sources of an encounter's copies that changed after the copies were
 * made, one per template or creature. A copy of a stash template goes by the
 * template's time and fields, else by its creature's revision, so a change to
 * another creature, the DM's own edits or another language asks nothing. A
 * source that is gone asks nothing.
 */
export function changedSources(enemies: readonly EncounterEnemy[], lookup: SourceLookup): ChangedSource[] {
  const groups = new Map<string, SourceGroup>();
  for (const e of enemies) {
    const id = e.templateId;
    const slug = e.creature;
    const key = id ? `t${id}` : slug ? `c${slug}` : null;
    if (!key) continue;
    let group = groups.get(key);
    if (!group) {
      group = id ? templateGroup(id, lookup) : creatureGroup(slug as string, lookup);
      groups.set(key, group);
    }
    group.copies.push(e);
  }
  const out: ChangedSource[] = [];
  for (const [key, g] of groups) {
    const source = g.resolve(g.copies);
    if (!source?.changed) continue;
    const { data, templateFor, locales } = source;
    out.push({
      key,
      name: data.name,
      count: g.copies.length,
      template: data,
      templateFor: templateFor ?? (() => data),
      locales,
      stamp: source.stamp,
      isCopy: g.isCopy,
    });
  }
  return out;
}
