import { deepEqual } from "@/lib/domain/character-patch";
import { holdsEntry, type HeldKind } from "@/lib/stash/holdings";
import { isGivenTo, type CharacterRef, type SessionData } from "@/lib/schemas/session";

// Who holds a session item or equipment card is read from the characters,
// who hold the stash entries (rule 1, as listStash does): a quest item in
// questItems or questItemsArchived, equipment in dmEquipment, matched as a
// take-back matches them (lib/stash/holdings.ts). The card's own givenTo and
// givenToRefs were a copy that only play mode wrote, so a give or take-back
// from Manage or the stash page left the card wrong. The copy is
// still stored for older code (expand/contract), written by a hand-over in
// play or the MCP and by nothing else (keepRecordedHolders); a card without
// a stash entry keeps its stored holders.

/** A live character of the campaign, with the lists it holds stash entries in. */
export type CharacterHoldings = { id: number; name: string; data: Record<string, unknown> };

type Card = { stashId: number | null; name: string; givenTo: string[]; givenToRefs: CharacterRef[] };

/**
 * The card with the characters holding its entry, those it already named
 * first. With `onlyNamed`, only the holders the card itself names.
 */
function withHolders<T extends Card>(card: T, kind: HeldKind, characters: readonly CharacterHoldings[], onlyNamed: boolean): T {
  if (card.stashId === null) return card;
  const entry = { stashId: card.stashId, name: card.name };
  const named = card.givenToRefs.map((r) => r.id);
  const rank = (id: number): number => (named.includes(id) ? named.indexOf(id) : named.length);
  const holders: CharacterRef[] = characters
    .filter((c) => holdsEntry(c.data, kind, entry))
    .filter((c) => !onlyNamed || isGivenTo(card.givenTo, card.givenToRefs, { id: c.id, name: c.name }))
    .sort((a, b) => rank(a.id) - rank(b.id) || a.id - b.id)
    .map((c) => ({ id: c.id, name: c.name }));
  return { ...card, givenTo: holders.map((h) => h.name), givenToRefs: holders };
}

/** Session data with every item's and equipment's holders read from the campaign's live characters. */
export function withCurrentHolders(data: SessionData, characters: readonly CharacterHoldings[]): SessionData {
  return {
    ...data,
    items: data.items.map((it) => withHolders(it, "quest", characters, false)),
    equipment: data.equipment.map((eq) => withHolders(eq, "equipment", characters, false)),
  };
}

/**
 * The holders as the players are shown them. A holder lets a player see a
 * card the DM has not revealed to them (filterSessionForPlayer), and holding
 * an entry says nothing about the session: it may have come from Manage, or
 * from another session that places the same entry. An item is only shown to
 * its holders once found, so its holders are read as for the DM. Equipment
 * has no found, so it keeps only the holders its card names who still hold
 * it: a take-back elsewhere drops them, and a give elsewhere shows nothing
 * new here (the player's summary lists it as come another way).
 */
export function withPlayerHolders(data: SessionData, characters: readonly CharacterHoldings[]): SessionData {
  return {
    ...data,
    items: data.items.map((it) => withHolders(it, "quest", characters, false)),
    equipment: data.equipment.map((eq) => withHolders(eq, "equipment", characters, true)),
  };
}

type Rec = Record<string, unknown>;

const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);

/** The card in a list that places the stash entry. */
function cardOf(list: unknown, stashId: number): Rec | undefined {
  return Array.isArray(list) ? list.find((c): c is Rec => isRec(c) && c.stashId === stashId) : undefined;
}

const sameHolders = (a: Rec, b: Rec): boolean => deepEqual(a.givenTo, b.givenTo) && deepEqual(a.givenToRefs, b.givenToRefs);

/**
 * A save's item and equipment lists with the stored holders kept on every card
 * with a stash entry whose holders the writer sent as they were in its base.
 * The base was read with the characters' holders, so a writer that changed
 * something else would otherwise store those, and a give from Manage would be
 * written into the card as a hand-over here. A writer that hands the card out
 * or takes it back (play mode, the MCP) changes them, and that is stored.
 * `patch` is the save as it will be written, `sent` and `base` as the writer
 * sent them, `stored` the session as stored (with current names).
 */
export function keepRecordedHolders(patch: Rec, sent: Rec, base: Rec, stored: SessionData): Rec {
  const out: Rec = { ...patch };
  for (const key of ["items", "equipment"] as const) {
    const list = patch[key];
    if (!Array.isArray(list) || !Array.isArray(base[key])) continue;
    out[key] = list.map((card: unknown) => {
      if (!isRec(card) || typeof card.stashId !== "number") return card;
      const asSent = cardOf(sent[key], card.stashId);
      const asBase = cardOf(base[key], card.stashId);
      const asStored = stored[key].find((c) => c.stashId === card.stashId);
      if (!asSent || !asBase || !asStored || !sameHolders(asSent, asBase)) return card;
      return { ...card, givenTo: asStored.givenTo, givenToRefs: asStored.givenToRefs };
    });
  }
  return out;
}
