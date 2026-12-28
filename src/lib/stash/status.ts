import type { TranslationKey } from "@/lib/i18n";
import { STASH_KINDS, type StashEntry, type StashKind } from "@/lib/schemas/stash";

export type StashStatusKind = "stash" | "placed" | "given";
export const STASH_FILTERS = ["all", "stash", "placed", "given"] as const;
export type StashFilter = (typeof STASH_FILTERS)[number];

/** The kind filter on the stash page: everything, or one kind. */
export const STASH_KIND_FILTERS = ["all", ...STASH_KINDS] as const;
export type StashKindFilter = (typeof STASH_KIND_FILTERS)[number];

/** What each kind is called on the page. */
export const STASH_KIND_LABEL_KEYS: Record<StashKind, TranslationKey> = {
  quest: "stash.kindItem",
  equipment: "stash.kindEquipment",
  npc: "stash.kindNpc",
  enemy: "stash.kindEnemy",
  place: "stash.kindPlace",
};

/**
 * Where an entry is, most "final" first: held by a character, else placed in a
 * session, else only in the stash. One source for the list, filters and detail.
 */
export function stashStatus(entry: StashEntry): StashStatusKind {
  if (entry.holders.some((h) => !h.archived)) return "given";
  if (entry.placements.length > 0) return "placed";
  return "stash";
}

export function matchesFilter(entry: StashEntry, filter: StashFilter): boolean {
  return filter === "all" || stashStatus(entry) === filter;
}

export function matchesKind(entry: StashEntry, kind: StashKindFilter): boolean {
  return kind === "all" || entry.kind === kind;
}

export function stashName(entry: StashEntry): string {
  return typeof entry.data.name === "string" ? entry.data.name : "";
}
