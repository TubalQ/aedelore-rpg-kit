// The rules entries a save of a kind in /system-admin takes away: the
// names that the value as it is live now has and the saved value lacks.
// Characters, stash entries and sessions store these by name, so a rename is
// a removal of the old name. The save route counts what still uses them
// (queries/rule-name-uses.ts). The named entries are races, classes,
// religions, spells and weapons; the armor kind's armor pieces, shields, body
// parts and sorts of worn equipment; the attributes kind's attributes and
// skills (the keys of a character's points); and the transform forms, which a
// transformed character keeps by key.

import { z } from "zod";
import { tolerantArray } from "@/lib/schemas/tolerant";

/** The kinds whose entries are stored by name elsewhere, and the field a character keeps the name in. */
export const NAMED_KIND_FIELDS = { races: "race", classes: "class", religions: "religion" } as const;
export type NamedKind = keyof typeof NAMED_KIND_FIELDS;

export function isNamedKind(kind: string): kind is NamedKind {
  return Object.hasOwn(NAMED_KIND_FIELDS, kind);
}

/** The lists of the armor kind whose names are stored elsewhere. */
export const ARMOR_LISTS = ["armor", "shields", "bodyParts", "wearSlots"] as const;
/** The maps of the attributes kind whose keys a character's points are stored under. */
export const ATTRIBUTE_MAPS = ["attributes", "skills"] as const;

/** What a removed name was: a kind's entry, or one list of the armor or attributes kind. */
export type NameKind = NamedKind | "weapons" | (typeof ARMOR_LISTS)[number] | (typeof ATTRIBUTE_MAPS)[number];

/** One name a save removes. A spell is a name in one class's list, a transform form a key in one class's forms. */
export type RemovedName =
  | { kind: NameKind; name: string }
  | { kind: "spells" | "transforms"; className: string; name: string };

const named = z.object({ name: z.string() });
const nameList = tolerantArray(named);
const keyed = z.record(z.string(), z.unknown()).catch({});
const namedDef = z.object({ data: z.record(z.string(), z.unknown()) });
const weaponsDef = z.object({ weapons: nameList });
const spellsDef = z.record(z.string(), nameList);
const armorDef = z.object({ armor: nameList, shields: nameList, bodyParts: tolerantArray(z.string()), wearSlots: nameList });
const attributesDef = z.object({ attributes: keyed, skills: keyed });
const transformsDef = z.record(z.string(), z.unknown());
const formsDef = z.object({ forms: keyed }).catch({ forms: {} });

/** The value's names by group (a class, an armor list, an attributes map); a value of another shape (an invalid row) has none. */
function namesOf(kind: string, value: unknown): Map<string, Set<string>> {
  const byGroup = new Map<string, Set<string>>();
  if (isNamedKind(kind)) {
    const parsed = namedDef.safeParse(value);
    if (parsed.success) byGroup.set("", new Set(Object.keys(parsed.data.data)));
  } else if (kind === "weapons") {
    const parsed = weaponsDef.safeParse(value);
    if (parsed.success) byGroup.set("", new Set(parsed.data.weapons.map((w) => w.name)));
  } else if (kind === "spells") {
    const parsed = spellsDef.safeParse(value);
    if (parsed.success) {
      for (const [cls, list] of Object.entries(parsed.data)) byGroup.set(cls, new Set(list.map((s) => s.name)));
    }
  } else if (kind === "armor") {
    const parsed = armorDef.safeParse(value);
    if (parsed.success) {
      const { armor, shields, bodyParts, wearSlots } = parsed.data;
      byGroup.set("armor", new Set(armor.map((a) => a.name)));
      byGroup.set("shields", new Set(shields.map((s) => s.name)));
      byGroup.set("bodyParts", new Set(bodyParts));
      byGroup.set("wearSlots", new Set(wearSlots.map((w) => w.name)));
    }
  } else if (kind === "attributes") {
    const parsed = attributesDef.safeParse(value);
    if (parsed.success) {
      for (const map of ATTRIBUTE_MAPS) byGroup.set(map, new Set(Object.keys(parsed.data[map])));
    }
  } else if (kind === "transforms") {
    const parsed = transformsDef.safeParse(value);
    if (parsed.success) {
      for (const [cls, def] of Object.entries(parsed.data)) byGroup.set(cls, new Set(Object.keys(formsDef.parse(def).forms)));
    }
  }
  return byGroup;
}

const isArmorList = (group: string): group is (typeof ARMOR_LISTS)[number] => (ARMOR_LISTS as readonly string[]).includes(group);
const isAttributeMap = (group: string): group is (typeof ATTRIBUTE_MAPS)[number] => (ATTRIBUTE_MAPS as readonly string[]).includes(group);

/** What a name of a group of a kind is when it is removed, or null for a kind no one stores names of. */
function removal(kind: string, group: string, name: string): RemovedName | null {
  if (kind === "spells" || kind === "transforms") return { kind, className: group, name };
  if (kind === "weapons" || isNamedKind(kind)) return { kind, name };
  if (kind === "armor" && isArmorList(group)) return { kind: group, name };
  if (kind === "attributes" && isAttributeMap(group)) return { kind: group, name };
  return null;
}

/** The names `before` has and `after` lacks, in the order of `before`. Other kinds remove none. */
export function removedNames(kind: string, before: unknown, after: unknown): RemovedName[] {
  const was = namesOf(kind, before);
  const now = namesOf(kind, after);
  const removed: RemovedName[] = [];
  for (const [group, names] of was) {
    for (const name of names) {
      if (now.get(group)?.has(name)) continue;
      const r = removal(kind, group, name);
      if (r) removed.push(r);
    }
  }
  return removed;
}

/** How a removed name is shown in the error: a spell or a transform form with its class. */
export function removedNameLabel(r: RemovedName): string {
  return r.kind === "spells" || r.kind === "transforms" ? `${r.className}: ${r.name}` : r.name;
}
