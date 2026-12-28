import type { CharacterData } from "@/lib/schemas/character";

type Relationships = CharacterData["relationships"];
type Patch = Pick<CharacterData, "relationships">;

export const RELATION_TYPES = [
  "Ally",
  "Friend",
  "Neutral",
  "Rival",
  "Enemy",
  "Mentor",
  "Student",
  "Business",
  "Family",
  "Romantic",
] as const;

export type RelationType = (typeof RELATION_TYPES)[number];

export function isRelationType(v: string): v is RelationType {
  return (RELATION_TYPES as readonly string[]).includes(v);
}

export function relationColor(rel: string): string {
  switch (rel) {
    case "Ally": case "Friend": case "Family": case "Romantic": return "text-accent-green";
    case "Enemy": case "Rival": return "text-accent-red";
    case "Mentor": case "Student": return "text-accent-blue";
    default: return "text-text-faint";
  }
}

/** A new relationship last in the list, or null for a blank name. */
export function addRelationshipPatch(relationships: Relationships, name: string, relation: string): Patch | null {
  if (!name.trim()) return null;
  return {
    relationships: [
      ...relationships,
      { name: name.trim(), relation, notes: "", archived: false },
    ],
  };
}

/** The relationship at `index` changed with `change`. */
export function updateRelationshipPatch(
  relationships: Relationships,
  index: number,
  change: Partial<Relationships[number]>,
): Patch {
  return { relationships: relationships.map((r, i) => (i === index ? { ...r, ...change } : r)) };
}

/** The `index`th archived relationship back among the active ones, or null when there is none. */
export function restoreRelationshipPatch(relationships: Relationships, index: number): Patch | null {
  const archivedIndices = relationships
    .map((r, i) => (r.archived ? i : -1))
    .filter((i) => i >= 0);
  const realIndex = archivedIndices[index];
  if (realIndex === undefined) return null;
  return updateRelationshipPatch(relationships, realIndex, { archived: false });
}
