// A player gives something to another character in the same campaign.
//
// Always a move: the giver loses it and the recipient has it at once. This
// module only plans the two data patches; the transaction that locks both
// rows and writes them is in lib/db/queries/player-give.ts.
//
// - A quest item (active or archived at the giver) lands in the recipient's
//   active questItems. A theft moves only an active one.
// - DM equipment moves as the giver had it, per-holder fields such as its HP
//   included. Taking it from the giver also empties the slot its "<name> (DM)"
//   copy was equipped in and takes a worn misc piece off (takeRowPatch).
// - Either way, a recipient who already holds the same stash entry (the DM
//   shared it) keeps theirs and gets no second one: the giver just loses it.
// - A pack item gives `count` of its stack (the whole stack by default). The
//   row is found by its id (findPackRow). It joins a pack row of the recipient's that is the same
//   thing (lib/character/pack.ts), else it is appended as a new row, without
//   the giver's row id, and never as starting gear: the recipient's
//   row is bought gear to it. The plan says when the row was starting gear
//   (isStartingGearRow), so the transaction can refuse the give while the
//   giver may still pick a new race or class (which would hand out a new
//   set), and when it is a free pick (isFreePickRow), which never moves: the
//   recipient might not pick freely, and the giver could pick more.

import type { PlayerGiveItem } from "@/lib/schemas/character";
import { addToPack, findPackRow, isFreePickRow } from "@/lib/character/pack";
import { isStartingGearRow } from "@/lib/character/starting-gear";
import { rowsOf, type Row } from "@/lib/character/raw-data";
import { HELD_LISTS, heldLists, holdsEntry, matchesHeld, takeRowPatch, type HeldEntry, type HeldKind } from "@/lib/stash/holdings";

/** The data patches for the giver (`from`) and the recipient (`to`); `to` is empty when the recipient already holds it. */
export type PlayerGivePlan = {
  from: Row;
  to: Row;
  /** The stash entry of the row that moved, when it has one (a pack item never has). */
  stashId?: number;
  /** A pack item: the name of the row that moved, as its pack has it. */
  packName?: string;
  /** A pack item that was the giver's starting gear. */
  startingGear?: true;
  /** A pack item that is a free pick (isFreePickRow): the give and the theft refuse it. */
  freePick?: true;
};

/** The list on the recipient a held row lands in. */
const RECEIVING_LIST: Record<HeldKind, string> = { quest: "questItems", equipment: "dmEquipment" };

function planHeld(giver: Row, recipient: Row, kind: HeldKind, entry: HeldEntry, activeOnly: boolean): PlayerGivePlan | null {
  const held = heldLists(kind, activeOnly).flatMap((key) => rowsOf(giver, key));
  // The row with the stash id asked for, before a row from before stash ids
  // that only shares its name.
  const row =
    (entry.stashId ? held.find((r) => r.stashId === entry.stashId) : undefined) ?? held.find((r) => matchesHeld(r, entry));
  if (!row) return null;
  const stashId = typeof row.stashId === "number" ? row.stashId : undefined;
  // Only this row leaves the giver, with its own equipped copies and worn
  // references; another row with the same name stays.
  const from = takeRowPatch(giver, kind, row);
  if (!from) return null;
  // A row with a stash id is the same entry only by that id; a row without
  // one is matched on its name, at the recipient too.
  const name = typeof row.name === "string" ? row.name : entry.name;
  const alreadyHeld =
    stashId !== undefined
      ? HELD_LISTS[kind].some((key) => rowsOf(recipient, key).some((r) => r.stashId === stashId))
      : holdsEntry(recipient, kind, { name });
  if (alreadyHeld) return { from, to: {}, stashId };
  const key = RECEIVING_LIST[kind];
  return { from, to: { [key]: [...rowsOf(recipient, key), row] }, stashId };
}

function planPack(giver: Row, recipient: Row, ref: Extract<PlayerGiveItem, { kind: "inventory" }>): PlayerGivePlan | null {
  const pack = rowsOf(giver, "inventory");
  const found = findPackRow(pack, ref);
  if (!found) return null;
  const { index, item: row } = found;
  const { starting, ...item } = row;
  const given = ref.count ?? item.quantity;
  if (given > item.quantity) return null;
  const left = item.quantity - given;
  // The giver's row keeps its id and every other key; only its quantity changes.
  const from = {
    inventory: left > 0 ? pack.map((r, i) => (i === index ? { ...r, quantity: left } : r)) : pack.filter((_, i) => i !== index),
  };
  const to = { inventory: addToPack(rowsOf(recipient, "inventory"), item, given) };
  return {
    from,
    to,
    packName: item.name,
    ...(isStartingGearRow(row) ? { startingGear: true as const } : {}),
    ...(isFreePickRow(row) ? { freePick: true as const } : {}),
  };
}

/** How a plan looks for the row: `activeOnly` skips archived quest items (a theft). */
export type PlanOptions = { activeOnly?: boolean };

/**
 * The patches that move `item` from the giver's data to the recipient's, or
 * null when the giver does not hold it (or not that many of a pack stack).
 * Only the lists that change are in a patch.
 */
export function planPlayerGive(giver: Row, recipient: Row, item: PlayerGiveItem, options: PlanOptions = {}): PlayerGivePlan | null {
  if (item.kind === "inventory") return planPack(giver, recipient, item);
  return planHeld(giver, recipient, item.kind, { stashId: item.stashId, name: item.name }, options.activeOnly === true);
}
