// What a character holds of a stash entry, and what taking it back removes.
//
// A character holds a quest item in `questItems` (or `questItemsArchived`
// once the player archived it) and equipment in `dmEquipment`. Equipping DM
// equipment puts a copy named "<name> (DM)" in a weapon/armor/shield slot, so
// taking the equipment back also empties those slots, and the weapons a
// wildshape set aside; otherwise the copy keeps giving its bonuses.
//
// An entry is matched on its stash id. Rows given before every item was a
// stash entry have no stash id, and those are matched on name.

import { isRow, rowsOf, type Row } from "@/lib/character/raw-data";

export type HeldKind = "quest" | "equipment";

/** The character lists that hold a stash entry of each kind, the active list first. */
export const HELD_LISTS: Record<HeldKind, readonly string[]> = {
  quest: ["questItems", "questItemsArchived"],
  equipment: ["dmEquipment"],
};

/**
 * The lists a give or a take looks in: every list of the kind, or only the
 * active one (a theft takes only an active quest item).
 */
export function heldLists(kind: HeldKind, activeOnly = false): readonly string[] {
  return activeOnly ? HELD_LISTS[kind].slice(0, 1) : HELD_LISTS[kind];
}

/** The stash entry to look for: its id when known, and its current name. */
export type HeldEntry = { stashId?: number; name: string };

export const DM_COPY_SUFFIX = " (DM)";

/** An equipped copy's name without the DM suffix: the name of the DM equipment behind it. */
export function withoutDmCopySuffix(name: string): string {
  return name.endsWith(DM_COPY_SUFFIX) ? name.slice(0, -DM_COPY_SUFFIX.length) : name;
}

/**
 * A held row's React key: its stash entry, else its place and name. A list
 * that shifts under a row (a give, a take-back) then neither moves an open
 * row nor an open dialog onto another item.
 */
export function heldRowKey(row: { stashId?: number; name: string }, index: number): string {
  return row.stashId ? `s${row.stashId}` : `n${index}:${row.name}`;
}

export function matchesHeld(row: Row, entry: HeldEntry): boolean {
  const name = typeof row.name === "string" ? row.name : "";
  if (entry.stashId) {
    if (row.stashId === entry.stashId) return true;
    return typeof row.stashId !== "number" && name === entry.name;
  }
  return name === entry.name;
}

/** Whether the character's data holds the entry (active or archived). */
export function holdsEntry(data: Row, kind: HeldKind, entry: HeldEntry): boolean {
  return HELD_LISTS[kind].some((k) => rowsOf(data, k).some((r) => matchesHeld(r, entry)));
}

/**
 * The stash entry of the held row a request names, read before any lock (a
 * request may name the row by its name alone): the request's own stash id,
 * else the stash id of the first held row with the name (in the active list
 * only with `activeOnly`). Undefined for a pack item, which is no stash
 * entry, and for a row without a stash id.
 */
export function heldStashId(
  data: Row,
  item: { kind: "inventory" } | { kind: HeldKind; name: string; stashId?: number },
  activeOnly = false,
): number | undefined {
  if (item.kind === "inventory") return undefined;
  if (item.stashId) return item.stashId;
  for (const key of heldLists(item.kind, activeOnly)) {
    for (const r of rowsOf(data, key)) {
      if (matchesHeld(r, { name: item.name }) && typeof r.stashId === "number") return r.stashId;
    }
  }
  return undefined;
}

/**
 * The data patch that takes the entry away from a character, or null when the
 * character does not hold it. Only the lists that change are in the patch.
 */
export function takeBackPatch(data: Row, kind: HeldKind, entry: HeldEntry): Row | null {
  return takePatch(data, kind, entry, (r) => matchesHeld(r, entry));
}

/**
 * Like takeBackPatch, for exactly one held row of the character's data (the
 * same object): a player's give moves the row they picked, and not also a
 * row from before stash ids that shares its name.
 */
export function takeRowPatch(data: Row, kind: HeldKind, row: Row): Row | null {
  const entry: HeldEntry = {
    stashId: typeof row.stashId === "number" ? row.stashId : undefined,
    name: typeof row.name === "string" ? row.name : "",
  };
  return takePatch(data, kind, entry, (r) => r === row);
}

function takePatch(data: Row, kind: HeldKind, entry: HeldEntry, isTaken: (r: Row) => boolean): Row | null {
  const patch: Row = {};

  if (kind === "quest") {
    for (const key of ["questItems", "questItemsArchived"] as const) {
      const list = rowsOf(data, key);
      const kept = list.filter((r) => !isTaken(r));
      if (kept.length !== list.length) patch[key] = kept;
    }
    return Object.keys(patch).length > 0 ? patch : null;
  }

  const held = rowsOf(data, "dmEquipment");
  const kept = held.filter((r) => !isTaken(r));
  if (kept.length === held.length) return null;
  patch.dmEquipment = kept;

  // The stored name can be older than the stash entry's current name, and the
  // copy got whichever name the player saw when equipping it.
  const names = new Set<string>([entry.name]);
  for (const r of held) if (isTaken(r) && typeof r.name === "string") names.add(r.name);
  const copies = new Set([...names].map((n) => `${n}${DM_COPY_SUFFIX}`));
  // A copy with a stash id is matched on it, as the bonuses read it: two
  // entries can share a name, and the other one's copy stays. A copy without
  // one, or with the id of nothing held, is matched on its name.
  const stashIds = (list: Row[]): Set<number> =>
    new Set(list.flatMap((r) => (typeof r.stashId === "number" ? [r.stashId] : [])));
  const takenIds = stashIds(held.filter((r) => isTaken(r)));
  if (entry.stashId) takenIds.add(entry.stashId);
  const keptIds = stashIds(kept);
  const isCopy = (r: Row): boolean => {
    if (typeof r.stashId === "number" && takenIds.has(r.stashId)) return true;
    if (typeof r.stashId === "number" && keptIds.has(r.stashId)) return false;
    return typeof r.name === "string" && copies.has(r.name);
  };

  for (const key of ["equippedWeapons", "equippedArmor"] as const) {
    const list = rowsOf(data, key);
    const left = list.filter((r) => !isCopy(r));
    if (left.length !== list.length) patch[key] = left;
  }
  if (isRow(data.equippedShield) && isCopy(data.equippedShield)) patch.equippedShield = null;

  // A wildshape sets the real weapons aside in transformState.originalData,
  // and Revert writes them back as they are: a copy left there would come back
  // after the equipment was taken. transformState is written whole, so the
  // patch carries all of it with only the weapons set aside changed.
  const state = data.transformState;
  if (isRow(state) && isRow(state.originalData)) {
    const aside = rowsOf(state.originalData, "equippedWeapons");
    const asideLeft = aside.filter((r) => !isCopy(r));
    if (asideLeft.length !== aside.length) {
      patch.transformState = { ...state, originalData: { ...state.originalData, equippedWeapons: asideLeft } };
    }
  }

  // A worn misc item is a reference to the DM equipment. Left behind, it made
  // the item count as worn again the moment the DM handed it back.
  const stillHeld = new Set(kept.flatMap((r) => (typeof r.name === "string" ? [r.name] : [])));
  const worn = rowsOf(data, "wornItems");
  const wornLeft = worn.filter((r) =>
    typeof r.stashId === "number"
      ? r.stashId !== entry.stashId
      : !(typeof r.name === "string" && names.has(r.name) && !stillHeld.has(r.name)),
  );
  if (wornLeft.length !== worn.length) patch.wornItems = wornLeft;

  return patch;
}

/**
 * A player's own write of their quest item lists. The sheet only moves items
 * between active and archived (and sends both lists whole); a player never
 * adds quest items, the DM hands them out. So every element must be one the
 * character already holds. An element with a stash id must match a held stash
 * id: the read lays that stash entry's name and description over it, so an
 * unheld id would show the player a DM's prepared item. Anything else is
 * dropped (a stale tab can also send an item the DM has since taken back).
 */
export function keepHeldQuestItems(current: Row, patch: Row): { patch: Row; dropped: number } {
  const held = HELD_LISTS.quest.flatMap((key) => rowsOf(current, key));
  const ids = new Set(held.map((r) => r.stashId).filter((id): id is number => typeof id === "number"));
  const names = new Set(held.map((r) => r.name).filter((n): n is string => typeof n === "string"));
  const isHeld = (e: unknown): boolean =>
    isRow(e) && (typeof e.stashId === "number" ? ids.has(e.stashId) : typeof e.name === "string" && names.has(e.name));

  const out: Row = { ...patch };
  let dropped = 0;
  for (const key of ["questItems", "questItemsArchived"] as const) {
    if (!(key in patch)) continue;
    const list = Array.isArray(patch[key]) ? (patch[key] as unknown[]) : [];
    const kept = list.filter(isHeld);
    dropped += list.length - kept.length;
    out[key] = kept;
  }
  return { patch: out, dropped };
}
