import { toNameList } from "@/lib/schemas/tolerant";
import { isGivenTo, type CharacterRef } from "@/lib/schemas/session";

// Who holds a session item or equipment (its `givenTo` list, and the ids in
// `givenToRefs`) when the DM hands it out or takes it back in play.
// The characters' own lists are changed by the server; this keeps the
// session card in step with them.

/** "move" hands it over (the others lose it), "share" gives one more character it too. */
export type GiveMode = "move" | "share";

/** The session lists an entry can be given from. */
export type GiveKind = "items" | "equipment";

/** An entry's holders: their names, and the character each name stands for. */
export type Holders = { givenTo: string[]; givenToRefs: CharacterRef[] };

/**
 * One holder on the card: the character with that id, or (id null) a name
 * stored without one.
 */
export type Holder = { id: number | null; name: string };

/**
 * The holders one by one, in the order of the names: a name with an id is
 * that character, a name stored without one is a holder without an id. Two
 * characters can share a name (one in the trash, one that took the name
 * since), and then they are two holders.
 */
export function holdersOf(h: Holders): Holder[] {
  return h.givenTo.flatMap((name): Holder[] => {
    const refs = h.givenToRefs.filter((r) => r.name === name);
    return refs.length > 0 ? refs.map((r) => ({ id: r.id, name })) : [{ id: null, name }];
  });
}

/**
 * Whether `target` holds it, the same way the player view decides (isGivenTo):
 * a name with an id is that character only, a name without one is whoever
 * has the name.
 */
export function holdsIt(h: Holders, target: CharacterRef): boolean {
  return isGivenTo(h.givenTo, h.givenToRefs, target);
}

export function givenAfterGive(current: Holders, target: CharacterRef, mode: GiveMode): Holders {
  if (mode === "move") return { givenTo: toNameList([target.name]), givenToRefs: [target] };
  return {
    givenTo: toNameList([...current.givenTo, target.name]),
    givenToRefs: [...current.givenToRefs.filter((r) => r.id !== target.id), target],
  };
}

/**
 * Without that holder: its id goes, and its name too unless another holder
 * (a character with the same name) still has it.
 */
export function givenAfterTakeBack(current: Holders, holder: Holder): Holders {
  const givenToRefs = current.givenToRefs.filter((r) => !(r.id === holder.id && r.name === holder.name));
  const nameStays = givenToRefs.some((r) => r.name === holder.name);
  return { givenTo: nameStays ? current.givenTo : current.givenTo.filter((n) => n !== holder.name), givenToRefs };
}

/** The character to take it back from: the holder's stored id, else a campaign character with its name. */
export function holderId(holder: Holder, characters: readonly CharacterRef[]): number | null {
  return holder.id ?? characters.find((c) => c.name === holder.name)?.id ?? null;
}

type Placed = { stashId: number | null; name: string } & Holders;

/**
 * Applies `change` to the entry's holders. The server answers after a round
 * trip, and by then the list may have changed (the MCP adds or removes during
 * play), so the entry is looked up again: at `index` if it is still the same
 * entry, otherwise by stash id or name. Returns the same list when the entry
 * is gone.
 */
export function withGivenTo<T extends Placed>(
  list: T[],
  index: number,
  ref: { stashId: number | null; name: string },
  change: (current: Holders) => Holders,
  extra: Partial<T> = {},
): T[] {
  const same = (e: T): boolean => (ref.stashId ? e.stashId === ref.stashId : e.name === ref.name);
  const at = list[index] && same(list[index]) ? index : list.findIndex(same);
  if (at < 0) return list;
  return list.map((e, i) => (i === at ? { ...e, ...extra, ...change(e) } : e));
}
