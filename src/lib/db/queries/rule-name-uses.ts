import { sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { NAMED_KIND_FIELDS, removedNameLabel, type NameKind, type RemovedName } from "@/lib/system-admin/removed-names";

// What still uses a rules entry that a save in /system-admin removes.
// Characters keep their race, class and religion by name
// (data.race/class/religion), their chosen spells by name within their class
// (data.spells[] with selected), their weapons, armor and shield by name
// (data.equippedWeapons/equippedArmor[].name, data.equippedShield.name), the
// body part each piece of armor sits on (equippedArmor[].bodypart), their
// attribute and skill points under the attribute's and skill's name
// (data.attributes, data.skills), and the form they are transformed into by
// its key within their class (data.transformState.active). Their DM
// equipment, stash equipment (campaign_items, kind equipment) and the
// equipment cards of sessions (game_sessions.data.equipment[]) name a base
// weapon, a base armor or shield (baseArmor), a body part and the sort a
// misc piece is worn as (wearSlot). An entry that is gone resolves to
// nothing there, without an error.
//
// A stash entry counts in a campaign that is not in the trash, and a session
// card in a session and campaign that are not. A character in the trash
// counts for the armor, attributes and transforms kinds, since restoring it
// brings the name back into play; for the kinds guarded first (races,
// classes, religions, spells, weapons) it does not.

/** How many characters, stash entries and sessions use one removed name. */
export interface RuleNameUse {
  name: string;
  characters: number;
  stashEntries: number;
  sessions: number;
}

type Count = { name: string; n: number };

async function counts(query: SQL): Promise<Map<string, number>> {
  const rows = Array.from(await db.execute(query)) as Count[];
  return new Map(rows.map((r) => [r.name, Number(r.n)]));
}

/** The names as a jsonb array literal parameter. */
const jsonNames = (names: string[]): SQL => sql`${JSON.stringify(names)}::jsonb`;

/**
 * Where the names of one kind are used: conditions on `n.name` for a
 * character `c`, a stash equipment entry `i` and a session `s`. Without a
 * condition nothing of that sort uses them.
 */
interface UseSites {
  characters: SQL;
  stashEntries?: SQL;
  sessions?: SQL;
  /** Whether a character in the trash counts. */
  trashedCharacters: boolean;
}

/** A DM equipment or session card list (a jsonb array) that holds a piece with these fields. */
const holds = (list: SQL, piece: SQL): SQL => sql`${list} @> jsonb_build_array(${piece})`;
/** A character's points under the name (a number above 0). */
const points = (map: string): SQL => sql`jsonb_path_exists(c.data -> ${map}::text -> n.name, '$ ? (@ > 0)')`;

/** A race, class or religion: the field a character keeps it in. */
const characterField = (field: string): UseSites => ({ characters: sql`c.data ->> ${field}::text = n.name`, trashedCharacters: false });

const SITES: Record<NameKind, UseSites> = {
  races: characterField(NAMED_KIND_FIELDS.races),
  classes: characterField(NAMED_KIND_FIELDS.classes),
  religions: characterField(NAMED_KIND_FIELDS.religions),
  weapons: {
    characters: sql`(${holds(sql`c.data -> 'equippedWeapons'`, sql`jsonb_build_object('name', n.name)`)}
      OR ${holds(sql`c.data -> 'dmEquipment'`, sql`jsonb_build_object('baseWeapon', n.name)`)})`,
    stashEntries: sql`i.data ->> 'baseWeapon' = n.name`,
    sessions: holds(sql`s.data -> 'equipment'`, sql`jsonb_build_object('baseWeapon', n.name)`),
    trashedCharacters: false,
  },
  armor: {
    characters: sql`(${holds(sql`c.data -> 'equippedArmor'`, sql`jsonb_build_object('name', n.name)`)}
      OR ${holds(sql`c.data -> 'dmEquipment'`, sql`jsonb_build_object('type', 'armor', 'baseArmor', n.name)`)})`,
    stashEntries: sql`i.data ->> 'type' = 'armor' AND i.data ->> 'baseArmor' = n.name`,
    sessions: holds(sql`s.data -> 'equipment'`, sql`jsonb_build_object('type', 'armor', 'baseArmor', n.name)`),
    trashedCharacters: true,
  },
  shields: {
    characters: sql`(c.data -> 'equippedShield' ->> 'name' = n.name
      OR ${holds(sql`c.data -> 'dmEquipment'`, sql`jsonb_build_object('type', 'shield', 'baseArmor', n.name)`)})`,
    stashEntries: sql`i.data ->> 'type' = 'shield' AND i.data ->> 'baseArmor' = n.name`,
    sessions: holds(sql`s.data -> 'equipment'`, sql`jsonb_build_object('type', 'shield', 'baseArmor', n.name)`),
    trashedCharacters: true,
  },
  bodyParts: {
    characters: sql`(${holds(sql`c.data -> 'equippedArmor'`, sql`jsonb_build_object('bodypart', n.name)`)}
      OR ${holds(sql`c.data -> 'dmEquipment'`, sql`jsonb_build_object('type', 'armor', 'bodypart', n.name)`)})`,
    stashEntries: sql`i.data ->> 'type' = 'armor' AND i.data ->> 'bodypart' = n.name`,
    sessions: holds(sql`s.data -> 'equipment'`, sql`jsonb_build_object('type', 'armor', 'bodypart', n.name)`),
    trashedCharacters: true,
  },
  wearSlots: {
    characters: holds(sql`c.data -> 'dmEquipment'`, sql`jsonb_build_object('type', 'misc', 'wearSlot', n.name)`),
    stashEntries: sql`i.data ->> 'type' = 'misc' AND i.data ->> 'wearSlot' = n.name`,
    sessions: holds(sql`s.data -> 'equipment'`, sql`jsonb_build_object('type', 'misc', 'wearSlot', n.name)`),
    trashedCharacters: true,
  },
  attributes: { characters: points("attributes"), trashedCharacters: true },
  skills: { characters: points("skills"), trashedCharacters: true },
};

async function nameUses(names: string[], sites: UseSites): Promise<RuleNameUse[]> {
  const live = sites.trashedCharacters ? sql`` : sql`c.deleted_at IS NULL AND`;
  const none = async (): Promise<Map<string, number>> => new Map();
  const [chars, stash, sessions] = await Promise.all([
    counts(sql`
      SELECT n.name, count(c.id) AS n
      FROM jsonb_array_elements_text(${jsonNames(names)}) AS n(name)
      JOIN characters c ON ${live} ${sites.characters}
      GROUP BY n.name`),
    sites.stashEntries
      ? counts(sql`
          SELECT n.name, count(i.id) AS n
          FROM jsonb_array_elements_text(${jsonNames(names)}) AS n(name)
          JOIN campaign_items i ON i.kind = 'equipment' AND ${sites.stashEntries}
          JOIN campaigns cp ON cp.id = i.campaign_id AND cp.deleted_at IS NULL
          GROUP BY n.name`)
      : none(),
    sites.sessions
      ? counts(sql`
          SELECT n.name, count(s.id) AS n
          FROM jsonb_array_elements_text(${jsonNames(names)}) AS n(name)
          JOIN game_sessions s ON s.deleted_at IS NULL AND ${sites.sessions}
          JOIN campaigns cp ON cp.id = s.campaign_id AND cp.deleted_at IS NULL
          GROUP BY n.name`)
      : none(),
  ]);
  return names.map((name) => ({
    name,
    characters: chars.get(name) ?? 0,
    stashEntries: stash.get(name) ?? 0,
    sessions: sessions.get(name) ?? 0,
  }));
}

type ClassName = { className: string; name: string };

/**
 * How many characters of each pair's class use the name: a spell they have
 * chosen (live characters), or the transform form they are in (the trash
 * too).
 */
async function classNameUses(kind: "spells" | "transforms", pairs: ClassName[]): Promise<RuleNameUse[]> {
  const uses =
    kind === "spells"
      ? sql`c.deleted_at IS NULL
          AND c.data -> 'spells' @> jsonb_build_array(jsonb_build_object('name', p.pair ->> 'name', 'selected', true))`
      : sql`c.data -> 'transformState' ->> 'active' = p.pair ->> 'name'`;
  const rows = Array.from(
    await db.execute(sql`
      SELECT p.ord, count(c.id) AS n
      FROM jsonb_array_elements(${JSON.stringify(pairs)}::jsonb) WITH ORDINALITY AS p(pair, ord)
      JOIN characters c ON c.data ->> 'class' = p.pair ->> 'className' AND ${uses}
      GROUP BY p.ord`),
  ) as { ord: string | number; n: string | number }[];
  const byOrd = new Map(rows.map((r) => [Number(r.ord), Number(r.n)]));
  return pairs.map((p, i) => ({
    name: removedNameLabel({ kind, ...p }),
    characters: byOrd.get(i + 1) ?? 0,
    stashEntries: 0,
    sessions: 0,
  }));
}

/**
 * The removed names that something still uses, with the counts, in the
 * order given per sort of name. Empty when nothing uses them, so the save may
 * go ahead.
 */
export async function ruleNameUses(removed: RemovedName[]): Promise<RuleNameUse[]> {
  if (removed.length === 0) return [];
  const pairs = (kind: "spells" | "transforms"): ClassName[] =>
    removed.flatMap((r) => (r.kind === kind ? [{ className: r.className, name: r.name }] : []));
  const spells = pairs("spells");
  const transforms = pairs("transforms");
  const byKind = new Map<NameKind, string[]>();
  for (const r of removed) {
    if (r.kind !== "spells" && r.kind !== "transforms") byKind.set(r.kind, [...(byKind.get(r.kind) ?? []), r.name]);
  }
  const uses = await Promise.all([
    spells.length > 0 ? classNameUses("spells", spells) : [],
    transforms.length > 0 ? classNameUses("transforms", transforms) : [],
    ...Array.from(byKind, ([kind, names]) => nameUses(names, SITES[kind])),
  ]);
  return uses.flat().filter((u) => u.characters + u.stashEntries + u.sessions > 0);
}
