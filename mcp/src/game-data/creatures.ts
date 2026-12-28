// The bestiary's values as /api/game-data serves them (the app's creatures
// kind of system_data): threat tiers with their value bands, morale levels and
// one stat row per creature. The lookup and the text the AI gets.

import type { ApiClient } from "../api/client.js";
import * as wikiApi from "../api/wiki.js";

/**
 * The fields of a creature in /api/game-data, in the app's order. The app
 * serves its list as `creatureFields` in /api/contracts; drift shows in /health.
 */
export const CREATURE_FIELDS = [
  "slug",
  "name",
  "nameSv",
  "tier",
  "swarmTier",
  "hp",
  "armor",
  "attacks",
  "reactions",
  "traits",
  "traitsSv",
  "morale",
  "victory",
  "victorySv",
] as const;

type Band<T> = { min: T; max: T } | null;

export interface CreatureTier {
  id: string;
  labelSv?: string;
  labelEn?: string;
  hp: Band<number>;
  armorHp: Band<number>;
  atk: number | null;
  damage: Band<string>;
  dodge: number | null;
  parry: number | null;
  toughness: number | null;
  note?: string;
}

// A text can have a Swedish twin (the *Sv keys); the AI is given the English
// ones, and a Swedish name also finds its creature.
export interface CreatureAttack {
  name: string;
  nameSv?: string;
  atk: number;
  damage: string;
  range: number | null;
  note: string | null;
  noteSv?: string;
}

export interface Creature {
  slug: string;
  name: string;
  nameSv?: string;
  tier: string;
  swarmTier: string | null;
  hp: number | null;
  armor: { name: string; nameSv?: string; hp: number } | null;
  attacks: CreatureAttack[];
  reactions: { dodge: number; parry: number; toughness: number; block: number | null };
  traits: string[];
  traitsSv?: string[];
  morale: string;
  victory: string | null;
  victorySv?: string;
}

export interface CreaturesData {
  wiki: { book: string; after: string; afterSv?: string };
  notes: string[];
  /** From how many together a creature takes its swarm tier; null when the system gives no number. */
  swarmSize: number | null;
  tiers: CreatureTier[];
  morales: { id: string; labelSv?: string; labelEn?: string }[];
  creatures: Creature[];
}

export const NO_CREATURES: CreaturesData = { wiki: { book: "", after: "" }, notes: [], swarmSize: null, tiers: [], morales: [], creatures: [] };

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Objects with a non-empty string under `key`; anything else is left out. */
function listOf<T>(v: unknown, key: string): T[] {
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is T => isRecord(x) && typeof x[key] === "string" && x[key] !== "");
}

/**
 * The creatures of a /api/game-data answer. An app without them (an older
 * version) gives none, and an entry without its id or slug is left out, so the
 * lookup says what it lacks instead of failing.
 */
export function readCreatures(raw: unknown): CreaturesData {
  if (!isRecord(raw)) return NO_CREATURES;
  const wiki = isRecord(raw.wiki) ? raw.wiki : {};
  return {
    wiki: {
      book: String(wiki.book ?? ""),
      after: String(wiki.after ?? ""),
      ...(typeof wiki.afterSv === "string" && wiki.afterSv.trim() ? { afterSv: wiki.afterSv } : {}),
    },
    notes: Array.isArray(raw.notes) ? raw.notes.filter((n): n is string => typeof n === "string") : [],
    swarmSize: Number.isInteger(raw.swarmSize) && Number(raw.swarmSize) >= 1 ? Number(raw.swarmSize) : null,
    tiers: listOf<CreatureTier>(raw.tiers, "id"),
    morales: listOf<CreaturesData["morales"][number]>(raw.morales, "id"),
    creatures: listOf<Creature>(raw.creatures, "slug"),
  };
}

const norm = (s: string): string => s.trim().toLowerCase();
const capitalize = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const signed = (n: number): string => (n < 0 ? String(n) : `+${n}`);
const label = (e: { id: string; labelEn?: string } | undefined, id: string): string => e?.labelEn?.trim() || e?.id || id;
/** "as a swarm of 5 or more", or "as a swarm" when the system gives no number. */
const asSwarm = (data: CreaturesData): string => (data.swarmSize === null ? "as a swarm" : `as a swarm of ${data.swarmSize} or more`);

/** A tier by id or by its Swedish or English label (any case). */
export function findTier(data: CreaturesData, query: string): CreatureTier | undefined {
  const q = norm(query).replace(/\s+/g, "_");
  return data.tiers.find(
    (t) => t.id === q || norm(t.labelEn ?? "").replace(/\s+/g, "_") === q || norm(t.labelSv ?? "").replace(/\s+/g, "_") === q,
  );
}

/**
 * Creatures for a name (English or Swedish) or slug: the exact one when there
 * is one, also a Swedish name typed without å, ä and ö ("grottvatte"),
 * otherwise every creature whose name or slug contains the query.
 */
export function findCreatures(data: CreaturesData, query: string): Creature[] {
  const q = norm(query);
  if (!q) return [];
  const svName = (c: Creature): string => norm(c.nameSv ?? "");
  const exact =
    data.creatures.find((c) => c.slug === q || norm(c.name) === q) ??
    data.creatures.find((c) => svName(c) !== "" && svName(c) === q) ??
    data.creatures.find((c) => svName(c) !== "" && asSlug(svName(c)) === asSlug(q));
  if (exact) return [exact];
  const slugQ = q.replace(/\s+/g, "-");
  return data.creatures.filter((c) => norm(c.name).includes(q) || (svName(c) !== "" && svName(c).includes(q)) || c.slug.includes(slugQ));
}

/**
 * A name as a wiki address: "Blink Dog" as "blink-dog", and "Grottvätte" as
 * "grottvatte" (å and ä as a, ö as o, after lowercasing, as the app's toSlug).
 */
export function asSlug(name: string): string {
  return norm(name)
    .replace(/[åä]/g, "a")
    .replace(/ö/g, "o")
    .replace(/['\u2019]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * The creature a name stood for before it was renamed: a creature's page in
 * the bestiary keeps its old address (the wiki's aliases), and the app answers
 * the old address with the page as it is now. Null when the name is no old
 * address of a creature.
 */
export async function creatureByOldName(client: ApiClient, data: CreaturesData, name: string): Promise<Creature | null> {
  const slug = asSlug(name);
  if (!slug || !data.wiki.book) return null;
  let page: Record<string, unknown>;
  try {
    page = await wikiApi.getPageBySlug(client, data.wiki.book, slug);
  } catch (err) {
    // A 404 is no old address; any other failure goes out as an error.
    if (err instanceof Error && err.message.startsWith("API 404")) return null;
    throw err;
  }
  const now = typeof page?.slug === "string" ? page.slug : "";
  if (!now || now === slug) return null;
  return data.creatures.find((c) => c.slug === now) ?? null;
}

/** One line with a tier's bands. */
export function tierBands(tier: CreatureTier): string {
  const parts = [tier.hp ? `HP ${tier.hp.min}-${tier.hp.max}` : "no HP cap"];
  if (tier.armorHp) parts.push(`armor HP ${tier.armorHp.min}-${tier.armorHp.max}`);
  if (tier.atk !== null) parts.push(`ATK ${signed(tier.atk)}`);
  if (tier.damage) parts.push(`damage ${tier.damage.min}-${tier.damage.max}`);
  const typical = (["dodge", "parry", "toughness"] as const).filter((r) => tier[r] !== null).map((r) => `${r} ${signed(tier[r] ?? 0)}`);
  if (typical.length) parts.push(`typical ${typical.join(", ")}`);
  if (tier.note) parts.push(tier.note);
  return parts.join(" | ");
}

/** A creature's full stat row, as the AI gets it. */
export function formatCreature(data: CreaturesData, c: Creature): string {
  const tier = data.tiers.find((t) => t.id === c.tier);
  const swarm = c.swarmTier ? data.tiers.find((t) => t.id === c.swarmTier) : undefined;
  const morale = data.morales.find((m) => m.id === c.morale);
  const r = c.reactions;
  const lines = [
    `# ${c.name}`,
    ...(c.nameSv?.trim() && c.nameSv.trim() !== c.name ? [`Swedish name: ${c.nameSv.trim()}`] : []),
    `Tier: ${label(tier, c.tier)}${c.swarmTier ? ` (${asSwarm(data)}: ${label(swarm, c.swarmTier)})` : ""} | HP: ${c.hp ?? "no HP cap"} | Armor: ${c.armor ? `${c.armor.name} (${c.armor.hp} HP)` : "none"} | Morale: ${label(morale, c.morale)}`,
    `Reactions: Dodge ${signed(r.dodge)}, Parry ${signed(r.parry)}, Toughness ${signed(r.toughness)}, Block ${r.block === null ? "none (no shield)" : signed(r.block)}`,
  ];
  if (c.attacks.length) {
    lines.push("Attacks:");
    for (const a of c.attacks) {
      lines.push(`- ${a.name}: ATK ${signed(a.atk)}, damage ${a.damage}${a.range !== null ? `, range ${a.range}` : ""}${a.note ? `. ${a.note}` : ""}`);
    }
  } else {
    lines.push("Attacks: none");
  }
  if (c.traits.length) {
    lines.push("Traits:");
    for (const t of c.traits) lines.push(`- ${t}`);
  }
  if (c.victory) lines.push(`Victory: ${c.victory}`);
  if (tier) lines.push(`Tier bands: ${tierBands(tier)}`);
  if (data.wiki.book) lines.push(`Wiki page: book "${data.wiki.book}", page "${c.slug}"`);
  return lines.join("\n");
}

/** The tiers with their bands and how many creatures each has, and the rules notes. */
export function formatTiers(data: CreaturesData): string {
  const count = (id: string) => data.creatures.filter((c) => c.tier === id).length;
  const lines = ["# Threat tiers", ...data.tiers.map((t) => `- ${label(t, t.id)} (${t.id}, ${count(t.id)} creatures): ${tierBands(t)}`)];
  if (data.morales.length) lines.push(`Morale levels: ${data.morales.map((m) => label(m, m.id)).join(", ")}`);
  if (data.swarmSize !== null) lines.push(`Swarm size: a creature with a swarm tier takes it from ${data.swarmSize} together.`);
  if (data.notes.length) lines.push("", "Rules:", ...data.notes.map((n) => `- ${n}`));
  lines.push("", "Look up a creature by name, or list a tier.");
  return lines.join("\n");
}

/** The creatures of a tier, with those that reach it as a swarm. */
export function formatTierList(data: CreaturesData, tier: CreatureTier): string {
  const line = (c: Creature) => `- ${c.name} [${c.slug}]: HP ${c.hp ?? "no HP cap"}`;
  const own = data.creatures.filter((c) => c.tier === tier.id);
  const swarms = data.creatures.filter((c) => c.swarmTier === tier.id && c.tier !== tier.id);
  const lines = [`# ${label(tier, tier.id)}: ${own.length} creatures`, `Bands: ${tierBands(tier)}`, ...own.map(line)];
  if (swarms.length) lines.push("", `${capitalize(asSwarm(data))}:`, ...swarms.map(line));
  return lines.join("\n");
}
