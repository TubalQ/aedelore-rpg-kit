// What a character has equipped and worn right now, for the read-only
// overview on Sheet III. Worn misc pieces are found and counted as the
// bonuses count them (wornPieceIndexes, dmWornView).

import type { CharacterData } from "@/lib/schemas/character";
import { BODY_PARTS, type BodyPart } from "@/lib/domain/armor";
import { getWearSlots, resolveWearSlot, wornPieceIndexes, type WearSlotData } from "@/lib/domain/wear-slots";
import { dmWornView } from "./dm-equipment";

export type WornSlotOverview = {
  slot: WearSlotData;
  /** The pieces worn in this sort, in put-on order; `counts` is false past the sort's limit. */
  items: { name: string; counts: boolean }[];
  /** How many of the sort are worn, up to its limit (as the wear button counts). */
  count: number;
};

export type WornOverview = {
  weapons: string[];
  armor: { part: BodyPart; name: string | null }[];
  shield: string | null;
  slots: WornSlotOverview[];
};

export function wornOverview(data: CharacterData): WornOverview {
  const { counting } = dmWornView(data);
  const pieces = wornPieceIndexes(data.dmEquipment, data.wornItems).filter((i) => i >= 0);
  const slots = getWearSlots().map((slot) => {
    const items = pieces
      .filter((i) => resolveWearSlot(data.dmEquipment[i].wearSlot)?.name === slot.name)
      .map((i) => ({ name: data.dmEquipment[i].name, counts: counting.has(i) }));
    return { slot, items, count: Math.min(items.length, slot.limit) };
  });
  return {
    weapons: data.equippedWeapons.map((w) => w.name),
    armor: BODY_PARTS.map((part) => ({ part, name: data.equippedArmor.find((a) => a.bodypart === part)?.name ?? null })),
    shield: data.equippedShield?.name ?? null,
    slots,
  };
}
