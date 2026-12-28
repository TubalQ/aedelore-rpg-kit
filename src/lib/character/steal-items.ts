// What a thief sees in a companion's bag: only the names of the
// target's active quest items, DM equipment and pack rows, never a
// description or a count, and never an archived quest item. Each comes with
// the reference the take sends back, as Sheet III's give names a row
// (lib/character/player-give.ts plans the move): a quest item or DM
// equipment by its stash id when it has one, a pack row by its row id. The
// ids are random handles and tell the thief nothing about the target. A stolen quest item lands in the thief's active quest items,
// as a given one does. Starting gear in the pack is not in the bag while the
// target's race and class step is open (startingGearLocked): a new choice
// would give the target a new set, so a stolen one would be a set for free.
// A free pick (isFreePickRow) is never in the bag: it stays with the
// character that picked it, as a give leaves it (player-give.ts).

import { InventoryItemSchema, type CharacterData, type StealItem } from "@/lib/schemas/character";
import { isStartingGearRow } from "@/lib/character/starting-gear";
import { isFreePickRow } from "@/lib/character/pack";

/** One thing in the bag: the key the dialog lists it by, what it is, the name the thief reads, and the reference the take sends back. */
export interface StealableItem {
  key: string;
  kind: StealItem["kind"];
  name: string;
  take: StealItem;
}

/**
 * The target's stealable things. `data` is the target's data in canonical
 * shape with the stash's content (the names of its quest items and DM
 * equipment); `rawPack` is its stored pack, whose row ids the take names,
 * as the give does. A row without an id (none since every row has one) is
 * left out: it cannot be named. `startingLocked`: the target's starting gear
 * stays with it (startingGearLocked), so its starting rows are left out. Free
 * picks are always left out.
 */
export function stealableItems(data: Pick<CharacterData, "questItems" | "dmEquipment">, rawPack: unknown, startingLocked = false): StealableItem[] {
  const out: StealableItem[] = [];
  data.questItems.forEach((row, i) => {
    const ref = row.stashId ? { stashId: row.stashId } : {};
    out.push({ key: row.stashId ? `q${row.stashId}` : `q-${i}-${row.name}`, kind: "quest", name: row.name, take: { kind: "quest", name: row.name, ...ref } });
  });
  data.dmEquipment.forEach((row, i) => {
    const ref = row.stashId ? { stashId: row.stashId } : {};
    out.push({ key: row.stashId ? `e${row.stashId}` : `e-${i}-${row.name}`, kind: "equipment", name: row.name, take: { kind: "equipment", name: row.name, ...ref } });
  });
  if (Array.isArray(rawPack)) {
    for (const row of rawPack) {
      const parsed = InventoryItemSchema.safeParse(row);
      if (!parsed.success || isFreePickRow(parsed.data) || (startingLocked && isStartingGearRow(parsed.data))) continue;
      const { id, name } = parsed.data;
      if (id) out.push({ key: `i:${id}`, kind: "inventory", name, take: { kind: "inventory", rowId: id } });
    }
  }
  return out;
}
