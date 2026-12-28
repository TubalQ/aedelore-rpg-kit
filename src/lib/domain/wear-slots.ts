// ─── Worn misc equipment - sourced from the active game system ───
//
// Misc DM equipment (necklace, ring, trinket ...) has no slot on the sheet: it
// is worn or not, and its bonuses count while it is worn. The sorts and how
// many of each a character can wear are rules data (armor kind, `wearSlots`,
// editable in /system-admin). A row from before the field existed reads the
// seed's, filled in by the server loader (src/systems/load.ts).

import type { Locale } from "@/lib/schemas/preferences";
import { labelIn } from "@/lib/i18n/game-texts";
import { withoutDmCopySuffix } from "@/lib/stash/holdings";
import { activeTexts, getSystem } from "@/systems/runtime";
import type { WearSlotData } from "@/systems/types";

export type { WearSlotData } from "@/systems/types";

export function getWearSlots(): readonly WearSlotData[] {
  return getSystem().armor.wearSlots ?? [];
}

/** The sort a misc item is worn as: its own if the system has it, else the last one. */
export function resolveWearSlot(wearSlot: string | undefined): WearSlotData | undefined {
  const slots = getWearSlots();
  return slots.find((s) => s.name === wearSlot) ?? slots[slots.length - 1];
}

export function wearSlotLabel(slot: WearSlotData, locale: Locale): string {
  return labelIn(activeTexts("armor"), slot.name, slot, locale);
}

/**
 * Counts worn misc items in the order they were put on: each call says whether
 * that item still fits its sort's limit. The bonus calculation and the sheet
 * both count with this, so they stop at the same item.
 */
export function wearCounter(): (wearSlot: string | undefined) => boolean {
  const worn = new Map<string, number>();
  return (wearSlot) => {
    const slot = resolveWearSlot(wearSlot);
    if (!slot) return false;
    const n = worn.get(slot.name) ?? 0;
    worn.set(slot.name, n + 1);
    return n < slot.limit;
  };
}

/** For items in put-on order: which of them count (their bonuses apply). */
export function wornThatCount(itemsInOrder: readonly { wearSlot?: string }[]): boolean[] {
  const fits = wearCounter();
  return itemsInOrder.map((item) => fits(item.wearSlot));
}

// ─── Which misc items are worn, and what a save may put on ───

type WornPiece = { name: string; type?: string; wearSlot?: string; stashId?: number };
type WornRef = { name: string; stashId?: number };

const isMisc = (p: WornPiece): boolean => p.type === "misc";

/**
 * Which piece of DM equipment each worn reference is (its index), or -1 when
 * it is none. The same model as the bonus calculation (bonus-calc.ts) and the
 * MCP server's wornPieces: each reference takes ONE piece, the one with its
 * stash id when there is one, else the first misc piece with its name (or the
 * name without the " (DM)" copy suffix) not taken yet. Two pieces with the
 * same name are then worn one per reference.
 */
export function wornPieceIndexes(dmEquipment: readonly WornPiece[], worn: readonly WornRef[]): number[] {
  const taken = new Set<number>();
  return worn.map((ref) => {
    let byId = -1;
    if (ref.stashId != null) dmEquipment.forEach((p, i) => p.stashId === ref.stashId && (byId = i));
    const name = dmEquipment.some((p) => p.name === ref.name) ? ref.name : withoutDmCopySuffix(ref.name);
    const index = byId >= 0 ? byId : dmEquipment.findIndex((p, i) => p.name === name && isMisc(p) && !taken.has(i));
    if (index < 0 || taken.has(index) || !isMisc(dmEquipment[index])) return -1;
    taken.add(index);
    return index;
  });
}

/** How many misc pieces of DM equipment are worn, per sort. */
export function wornPerSlot(dmEquipment: readonly WornPiece[], worn: readonly WornRef[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const index of wornPieceIndexes(dmEquipment, worn)) {
    const slot = index >= 0 ? resolveWearSlot(dmEquipment[index].wearSlot) : undefined;
    if (slot) out.set(slot.name, (out.get(slot.name) ?? 0) + 1);
  }
  return out;
}

export type WearRefusal =
  | { reason: "wear_slot_full"; slot: string; labelSv: string; labelEn: string; limit: number }
  | { reason: "not_wearable"; name: string };

/** A worn list the server writes: the references kept, and how many were dropped. */
export type WornKept<T extends WornRef> = { worn: T[]; dropped: number };

const refKey = (r: WornRef): string => `${r.stashId ?? ""}|${r.name}`;

/** Whether a reference that is no piece names DM equipment that is not misc (a weapon, armor or shield). */
function namesNonMisc(dmEquipment: readonly WornPiece[], ref: WornRef): boolean {
  const name = withoutDmCopySuffix(ref.name);
  return dmEquipment.some((p) => !isMisc(p) && ((ref.stashId != null && p.stashId === ref.stashId) || p.name === ref.name || p.name === name));
}

/**
 * The server's check of a new worn list against the stored one, with the same
 * rule as the sheet's wear button and counted as the bonuses count
 * (wornPieceIndexes). Putting on DM equipment that is not misc is refused, and
 * so is a sort going past its limit. A sort that was already past it (the
 * limit lowered in /system-admin, or a save from before this check) may stay
 * there, but not grow. A reference that is no piece (the DM took the item
 * back, or it is worn twice) gives nothing, and is dropped without a word, as
 * keepHeldQuestItems drops quest items the character no longer holds.
 */
export function checkWornItems<T extends WornRef>(
  dmEquipment: readonly WornPiece[],
  before: readonly WornRef[],
  after: readonly T[],
): WornKept<T> | WearRefusal {
  const had = new Map<string, number>();
  for (const r of before) had.set(refKey(r), (had.get(refKey(r)) ?? 0) + 1);
  const pieces = wornPieceIndexes(dmEquipment, after);
  const kept: T[] = [];
  for (const [k, r] of after.entries()) {
    const left = had.get(refKey(r)) ?? 0;
    if (left > 0) had.set(refKey(r), left - 1);
    else if (pieces[k] < 0 && namesNonMisc(dmEquipment, r)) return { reason: "not_wearable", name: r.name };
    if (pieces[k] >= 0) kept.push(r);
  }
  const was = wornPerSlot(dmEquipment, before);
  for (const [name, count] of wornPerSlot(dmEquipment, kept)) {
    const slot = getWearSlots().find((s) => s.name === name);
    if (slot && count > slot.limit && count > (was.get(name) ?? 0)) {
      return { reason: "wear_slot_full", slot: name, labelSv: wearSlotLabel(slot, "sv"), labelEn: wearSlotLabel(slot, "en"), limit: slot.limit };
    }
  }
  return { worn: kept, dropped: after.length - kept.length };
}
