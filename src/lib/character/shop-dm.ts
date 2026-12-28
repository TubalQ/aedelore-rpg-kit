// The custom shop and the repair of the DM's equipment, as they touch a
// character: what the custom shop offers (the DM equipment the DM ticked,
// priced and stocked in the stash), what one costs this character, what a
// purchase changes in its data, and what restoring a held DM item's HP costs.
// Pure: the page shows these prices, and the shop endpoint
// (lib/db/queries/shop.ts) computes them again under the locks.

import type { CharacterData } from "@/lib/schemas/character";
import { dmRepairSlot, type ShopDmOffer, type ShopDmSource } from "@/lib/schemas/shop";
import type { StashEquipment } from "@/lib/schemas/stash";
import type { ShopRules } from "@/systems/types";
import { parsePrice, repairPercent, repairPrice, unitPrice, worthinessPercent } from "@/lib/domain/shop";
import { holdsEntry } from "@/lib/stash/holdings";
import { rowsOf, type Row } from "@/lib/character/raw-data";
import type { Repair } from "@/lib/character/shop";

/** A DM item the custom shop offers this character: its price before Worthiness, how many are left, and its content. */
export interface DmOffer {
  stashId: number;
  name: string;
  /** The price in copper before Worthiness. */
  base: number;
  stock: number;
  /** None left: shown, but not for sale. */
  soldOut: boolean;
  equipment: StashEquipment;
}

/** A price text's worth in copper, or null when it does not parse to at least 1 cp (such an item is not offered or repaired). */
export function dmBase(price: string | null | undefined, shop: ShopRules): number | null {
  const base = parsePrice(price ?? undefined, shop);
  return base !== null && base >= 1 ? base : null;
}

/** The custom shop's offers, in the stash's order: every item whose price parses to at least 1 cp, a sold-out one flagged. */
export function dmOffers(items: readonly ShopDmOffer[], shop: ShopRules): DmOffer[] {
  const out: DmOffer[] = [];
  for (const item of items) {
    const base = dmBase(item.price, shop);
    if (base === null) continue;
    const stock = Math.max(0, item.stock);
    out.push({ stashId: item.stashId, name: item.equipment.name, base, stock, soldOut: stock < 1, equipment: item.equipment });
  }
  return out;
}

/** What one of the DM item costs this character: Worthiness changes it as in the catalog, rounded up to a whole copper. */
export function dmBuyPrice(offer: Pick<DmOffer, "base">, data: CharacterData, shop: ShopRules): number {
  return unitPrice(offer.base, worthinessPercent(data.worthiness, shop));
}

export type BuyDmPlan = { ok: true; patch: Record<string, unknown> } | { ok: false; refused: "held" };

/**
 * The data patch a custom-shop purchase makes: the item lands in the DM
 * equipment list, linked to its stash entry, as a give from the stash puts it
 * there. A character holds an entry once: one it already holds (by stash id,
 * or a row given before stash ids by name) is refused. The list is rewritten
 * from the stored rows (`rawData`), so every row keeps all it has.
 */
export function planBuyDm(rawData: Row, stashId: number, equipment: StashEquipment): BuyDmPlan {
  if (holdsEntry(rawData, "equipment", { stashId, name: equipment.name })) return { ok: false, refused: "held" };
  return { ok: true, patch: { dmEquipment: [...rowsOf(rawData, "dmEquipment"), { ...equipment, stashId }] } };
}

/** The stash entries of the DM equipment the data holds. */
export function heldStashIds(data: Row): number[] {
  const ids = rowsOf(data, "dmEquipment")
    .map((r) => r.stashId)
    .filter((id): id is number => typeof id === "number" && Number.isSafeInteger(id) && id > 0);
  return [...new Set(ids)];
}

/**
 * The HP the sheet shows for a held DM item: its worn copy's when worn, else
 * the row's own, else the stash entry's (as the sheet's hydrated row shows
 * it), whole when neither has one, against the item's full HP. The page reads
 * hydrated data and the server the stored rows: both land on the same HP.
 */
function dmItemHp(data: CharacterData, stashId: number, rowHp: number | undefined, source: ShopDmSource): { hp: number; maxHp: number | null } {
  const armor = data.equippedArmor.find((a) => a.stashId === stashId);
  if (armor) return { hp: armor.hp, maxHp: armor.maxHp };
  if (data.equippedShield?.stashId === stashId) return { hp: data.equippedShield.hp, maxHp: data.equippedShield.maxHp };
  const maxHp = source.maxHp;
  return { hp: rowHp ?? source.hp ?? maxHp ?? 0, maxHp };
}

/**
 * The held DM items with HP that have lost some and have a price in the
 * stash (`sources`), with what restoring them costs this character: the
 * rules' repair share of the price times the HP lost over the full HP, after
 * Worthiness, rounded up to a whole copper. Only rows the character holds
 * count: a worn copy whose stash entry it does not hold is never repaired.
 */
export function dmRepairs(data: CharacterData, sources: readonly ShopDmSource[], shop: ShopRules): Repair[] {
  const percent = worthinessPercent(data.worthiness, shop);
  const share = repairPercent(shop);
  const bySource = new Map(sources.map((s) => [s.stashId, s]));
  const seen = new Set<number>();
  const out: Repair[] = [];
  for (const row of data.dmEquipment) {
    const id = row.stashId;
    const source = id !== undefined ? bySource.get(id) : undefined;
    if (id === undefined || !source || seen.has(id)) continue;
    seen.add(id);
    const base = dmBase(source.price, shop);
    const { hp, maxHp } = dmItemHp(data, id, row.hp, source);
    if (base === null || maxHp === null || !(maxHp > 0) || hp >= maxHp) continue;
    const price = repairPrice(base, percent, hp, maxHp, share);
    if (price > 0) out.push({ slot: dmRepairSlot(id), name: source.name, hp: Math.max(0, hp), maxHp, price });
  }
  return out;
}
