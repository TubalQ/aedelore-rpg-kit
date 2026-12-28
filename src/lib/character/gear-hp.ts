// The HP of base gear (armor and shields; weapons have none), and the cap a
// save holds it to: a worn piece's HP at most its max HP (and a base piece's
// max HP at most the catalog piece's), and a pack row's
// `ref.hp` (a damaged piece taken off) at most the catalog piece's HP. The
// sheet writes these lists whole, so a value above the max is held there
// silently, as a merged HP is held at max HP, instead of refusing the whole
// list (and the pack with it). Pure, so tests and the browser can use it.

import { WEAPONS } from "@/lib/domain/weapons";
import { ARMOR, SHIELDS } from "@/lib/domain/armor";
import { isRow, type Row } from "@/lib/character/raw-data";
import { GearRefSchema, type GearRef } from "@/lib/schemas/shop";
import type { CharacterData, DmEquipment } from "@/lib/schemas/character";
import { DM_COPY_SUFFIX } from "@/lib/stash/holdings";

/** The base item a reference names: its price text and its full HP (null for a weapon); null when the game has no such item. */
export function catalogGear(ref: Pick<GearRef, "kind" | "name" | "bodypart">): { cost: string | undefined; maxHp: number | null } | null {
  if (ref.kind === "weapon") {
    const weapon = WEAPONS.find((w) => w.name === ref.name);
    return weapon ? { cost: weapon.cost, maxHp: null } : null;
  }
  if (ref.kind === "shield") {
    const shield = SHIELDS.find((s) => s.name === ref.name);
    return shield ? { cost: shield.cost, maxHp: shield.hp } : null;
  }
  // A row from before body parts were stored finds its piece by the name, as equipping does.
  const bodypart = ref.bodypart ?? ARMOR.find((a) => a.name === ref.name)?.bodypart;
  const piece = ARMOR.find((a) => a.name === ref.name && a.bodypart === bodypart);
  return piece ? { cost: piece.cost, maxHp: piece.hp } : null;
}

/**
 * A worn piece with its max HP held at the catalog piece's and its HP at its
 * max HP. The catalog piece is found by the name (and for armor the body
 * part); DM equipment (a stashId) and a name the game lacks keep their own
 * max. A max of 0 or none is no max yet, and the piece is kept as it is.
 */
function cappedWorn(piece: unknown, kind: "armor" | "shield"): unknown {
  if (!isRow(piece) || typeof piece.hp !== "number" || typeof piece.maxHp !== "number") return piece;
  const catalogMax =
    piece.stashId == null && typeof piece.name === "string"
      ? catalogGear({ kind, name: piece.name, bodypart: typeof piece.bodypart === "string" ? piece.bodypart : undefined })?.maxHp
      : null;
  const maxHp = catalogMax != null && catalogMax > 0 && piece.maxHp > catalogMax ? catalogMax : piece.maxHp;
  const hp = maxHp > 0 && piece.hp > maxHp ? maxHp : piece.hp;
  return hp === piece.hp && maxHp === piece.maxHp ? piece : { ...piece, hp, maxHp };
}

/**
 * A pack row with its reference's HP held at the catalog piece's: at or above
 * it, the piece is whole, and its reference drops `hp` as a whole piece taken
 * off has none (armorRef, shieldRef). A weapon (no HP), a piece the game no
 * longer has, or a reference the schema does not read is kept as it is.
 */
function cappedPackRow(row: unknown): unknown {
  if (!isRow(row) || !isRow(row.ref)) return row;
  const ref = GearRefSchema.safeParse(row.ref);
  if (!ref.success || ref.data.hp === undefined) return row;
  const max = catalogGear(ref.data)?.maxHp;
  if (max == null || max <= 0 || ref.data.hp < max) return row;
  const { hp: _hp, ...whole } = row.ref;
  return { ...row, ref: whole };
}

/**
 * The data (a save's patch, or a new sheet's data) with the gear's HP held
 * at its max: each worn armor piece and the shield at its max HP (a base
 * piece's max HP at the catalog piece's), and each
 * pack row's `ref.hp` at the catalog piece's HP. Only the keys it holds are
 * touched; who owns what and how many (ownedGearGrowth) never changes.
 */
export function capGearHp(data: Row): Row {
  const out: Row = { ...data };
  if (Array.isArray(data.equippedArmor)) out.equippedArmor = data.equippedArmor.map((piece) => cappedWorn(piece, "armor"));
  if ("equippedShield" in data) out.equippedShield = cappedWorn(data.equippedShield, "shield");
  if (Array.isArray(data.inventory)) out.inventory = data.inventory.map(cappedPackRow);
  return out;
}

/** Where the max HP of held DM equipment comes from in a save (capHeldGearHp). */
export interface HeldGearMax {
  /** The DM equipment the character holds after the save, as the sheet shows it (heldDmEquipment). */
  held: readonly Pick<DmEquipment, "name" | "type" | "hp" | "maxHp" | "stashId">[];
  /** The max HP of the campaign stash's entry, null without one (stashEquipmentMaxHp). */
  stashMax: (stashId: number) => number | null;
  /** The worn copies as stored before the save. */
  stored: Pick<CharacterData, "equippedArmor" | "equippedShield">;
}

const isCopyOf = (piece: Row, e: { name: string; stashId?: number }): boolean =>
  (e.stashId != null && piece.stashId === e.stashId) || piece.name === `${e.name}${DM_COPY_SUFFIX}`;

/**
 * The max HP a worn copy of DM equipment has, as the sheet shows it:
 * the held item's (which is the stash entry's when there is one, as
 * heldDmEquipment and dmUpdateEquipmentHp have it), else the stash entry's
 * (an item taken back), else the stored copy's. Null for anything else.
 */
function heldCopyMax(piece: Row, kind: "armor" | "shield", src: HeldGearMax): number | null {
  if (piece.stashId == null && !(typeof piece.name === "string" && piece.name.endsWith(DM_COPY_SUFFIX))) return null;
  const item = src.held.find((e) => e.type === kind && isCopyOf(piece, e));
  // The same max dmArmorCopy and dmShieldCopy give the copy on a read.
  if (item) return item.maxHp ?? item.hp ?? 10;
  const fromStash = typeof piece.stashId === "number" ? src.stashMax(piece.stashId) : null;
  if (fromStash != null) return fromStash;
  const same = (c: { name: string; stashId?: number }): boolean =>
    (c.stashId != null && piece.stashId === c.stashId) || (piece.stashId == null && c.name === piece.name);
  const shield = src.stored.equippedShield;
  const stored =
    kind === "shield"
      ? (shield && same(shield) ? shield : undefined)
      : src.stored.equippedArmor.find((a) => same(a) && a.bodypart === piece.bodypart);
  return stored ? stored.maxHp : null;
}

function cappedHeldCopy(piece: unknown, kind: "armor" | "shield", src: HeldGearMax): unknown {
  if (!isRow(piece) || typeof piece.hp !== "number") return piece;
  const maxHp = heldCopyMax(piece, kind, src);
  if (maxHp == null || maxHp <= 0) return piece;
  const hp = Math.min(piece.hp, maxHp);
  return hp === piece.hp && maxHp === piece.maxHp ? piece : { ...piece, hp, maxHp };
}

/** A held DM equipment row: the stash entry's max, HP at most that; without an entry, HP at most its own max. */
function cappedHeldRow(row: unknown, src: HeldGearMax): unknown {
  if (!isRow(row)) return row;
  const fromStash = typeof row.stashId === "number" ? src.stashMax(row.stashId) : null;
  const maxHp = fromStash ?? (typeof row.maxHp === "number" ? row.maxHp : null);
  if (maxHp == null || maxHp <= 0) return row;
  const hp = typeof row.hp === "number" ? Math.min(row.hp, maxHp) : row.hp;
  const keepsMax = fromStash == null || row.maxHp === maxHp;
  return hp === row.hp && keepsMax ? row : { ...row, hp, ...(fromStash != null ? { maxHp } : {}) };
}

/**
 * The data (a save's patch) with held DM equipment at its max HP: a
 * worn copy and the row it was given as get the max the sheet shows them
 * (heldCopyMax; never the save's own), and HP at most that. As for base
 * gear (capGearHp), the save is held there silently, not refused: the sheet
 * writes these lists whole, and what is held is no new gear
 * (ownedGearGrowth refuses that). Only the keys it holds are touched.
 */
export function capHeldGearHp(data: Row, src: HeldGearMax): Row {
  const out: Row = { ...data };
  if (Array.isArray(data.equippedArmor)) out.equippedArmor = data.equippedArmor.map((piece) => cappedHeldCopy(piece, "armor", src));
  if ("equippedShield" in data) out.equippedShield = cappedHeldCopy(data.equippedShield, "shield", src);
  if (Array.isArray(data.dmEquipment)) out.dmEquipment = data.dmEquipment.map((row) => cappedHeldRow(row, src));
  return out;
}
