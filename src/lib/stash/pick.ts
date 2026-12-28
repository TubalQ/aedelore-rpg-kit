import type { ContentKind } from "@/lib/schemas/session";
import { STASH_KIND_TABLE, StashNpcSchema, StashPlaceSchema, StashQuestSchema, type StashEntry, type StashKind } from "@/lib/schemas/stash";

// "Take from the stash" in the planning view: the entry becomes a new card in
// the editor's own copy of the session, linked by its stashId, and is saved
// with the rest of the session.

/**
 * The session card kind each stash kind is placed as. An enemy template is no
 * card: it is copied into an encounter from the scene's combat tab.
 */
const CARD_KIND: Record<StashKind, ContentKind | null> = {
  quest: "item",
  equipment: "equipment",
  npc: "npc",
  enemy: null,
  place: "place",
};

/** Whether "Take from the stash" offers the entry as a card. */
export function pickableAsCard(entry: StashEntry): boolean {
  return CARD_KIND[entry.kind] !== null;
}

/** The card a picked entry becomes: its kind and its first fields (the entry's content and id), or null for no card. */
export function pickedCard(entry: StashEntry): { kind: ContentKind; init: Record<string, unknown> } | null {
  const kind = CARD_KIND[entry.kind];
  if (kind === null) return null;
  if (entry.kind === "quest") {
    const quest = StashQuestSchema.partial().parse(entry.data);
    return { kind, init: { name: quest.name ?? "", description: quest.description ?? "", stashId: entry.id } };
  }
  if (entry.kind === "npc") {
    const npc = StashNpcSchema.partial().parse(entry.data);
    return { kind, init: { name: npc.name ?? "", role: npc.role ?? "", description: npc.description ?? "", stashId: entry.id } };
  }
  if (entry.kind === "place") {
    // A new visit to the place.
    const place = StashPlaceSchema.partial().parse(entry.data);
    return { kind, init: { name: place.name ?? "", description: place.description ?? "", stashId: entry.id } };
  }
  return { kind, init: { ...entry.data, stashId: entry.id } };
}

/** A stash place as the editor's place lists offer it. */
export type StashPlaceOption = { id: number; name: string; description: string };

/** The places among the stash's entries, by name. */
export function stashPlaceOptions(entries: readonly StashEntry[]): StashPlaceOption[] {
  return entries.flatMap((e) => {
    if (e.kind !== "place") return [];
    const place = StashPlaceSchema.safeParse(e.data);
    return place.success ? [{ id: e.id, name: place.data.name, description: place.data.description }] : [];
  });
}

/**
 * Whether an entry can be taken into a session that already places it: an
 * NPC may stand several times in one session and a place be visited several
 * times, an item or a piece of equipment only once.
 */
export function pickableAgain(kind: StashKind): boolean {
  return STASH_KIND_TABLE[kind].repeatable;
}
