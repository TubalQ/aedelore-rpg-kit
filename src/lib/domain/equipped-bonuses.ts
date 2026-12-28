// An equipped weapon, armor piece or shield is a copy made when it was
// equipped. Only DM equipment carries stat bonuses, and the DM equipment is the
// source: a copy's own `bonuses` are what it had when it was equipped. A player
// could write any bonuses into a copy, so in a player's save a copy
// keeps bonuses only as its DM equipment has them, and loses them otherwise.

import { withoutDmCopySuffix } from "@/lib/stash/holdings";

type Rec = Record<string, unknown>;
type Dm = { name: string; stashId?: number | null; bonuses?: unknown };

const EQUIPPED_LISTS = ["equippedWeapons", "equippedArmor"] as const;
export const EQUIPPED_KEYS = [...EQUIPPED_LISTS, "equippedShield"] as const;

const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * The DM equipment an equipped copy was made from: by its stash id, else by
 * its name (with or without the " (DM)" suffix). Undefined for a copy of
 * something else, like a weapon from the system's list.
 */
export function backingDmEquipment<T extends Dm>(copy: Rec, dmEquipment: readonly T[]): T | undefined {
  if (typeof copy.stashId === "number") {
    const byId = dmEquipment.find((d) => d.stashId === copy.stashId);
    if (byId) return byId;
  }
  if (typeof copy.name !== "string" || !copy.name) return undefined;
  const plain = withoutDmCopySuffix(copy.name);
  return dmEquipment.find((d) => d.name === copy.name) ?? dmEquipment.find((d) => d.name === plain);
}

function withBackedBonuses(copy: unknown, dmEquipment: readonly Dm[]): unknown {
  if (!isRec(copy) || !("bonuses" in copy)) return copy;
  const dm = backingDmEquipment(copy, dmEquipment);
  const { bonuses: _own, ...rest } = copy;
  return dm && Array.isArray(dm.bonuses) && dm.bonuses.length > 0 ? { ...rest, bonuses: dm.bonuses } : rest;
}

/** The patch with every equipped copy's bonuses set from the DM equipment behind it, or removed. */
export function keepBackedBonuses(patch: Rec, dmEquipment: readonly Dm[]): Rec {
  const out: Rec = { ...patch };
  for (const key of EQUIPPED_LISTS) {
    if (Array.isArray(out[key])) out[key] = (out[key] as unknown[]).map((c) => withBackedBonuses(c, dmEquipment));
  }
  if (isRec(out.equippedShield)) out.equippedShield = withBackedBonuses(out.equippedShield, dmEquipment);
  return out;
}
