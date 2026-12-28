import { z } from "zod";
import { PackRowIdSchema } from "@/lib/schemas/pack-row";
import type { StashEquipment } from "@/lib/schemas/stash";

// The DM's shop. Here, not in lib/domain/shop.ts, so the database
// schema and the character schema can name these without loading the rules.

/**
 * The shops a DM opens. `custom` sells the DM's own equipment the DM ticked,
 * priced and stocked in the stash; the base catalog has no such tier.
 */
export const SHOP_SIZES = ["small", "medium", "large", "custom"] as const;
export type ShopSize = (typeof SHOP_SIZES)[number];

/** The sizes that sell the game's catalog, smallest first: an item is in a shop at least its tier's size. */
export const CATALOG_SIZES = ["small", "medium", "large"] as const;
export type CatalogSize = (typeof CATALOG_SIZES)[number];

/** An item's least shop: the size from which it is sold, or never. An item without one is sold in a large shop. */
export const SHOP_TIERS = [...CATALOG_SIZES, "never"] as const;
export type ShopTier = (typeof SHOP_TIERS)[number];

/** What the catalog sells. Weapons, armor and shields land in the pack as rows that know what they are. */
export const SHOP_KINDS = ["weapon", "ammunition", "armor", "shield", "potion"] as const;
export type ShopKind = (typeof SHOP_KINDS)[number];

/** The kinds a pack row can be, so it can be equipped from the pack. */
export const GEAR_KINDS = ["weapon", "armor", "shield"] as const;
export type GearKind = (typeof GEAR_KINDS)[number];

/** What the shop log names: the catalog's kinds, and the DM's own equipment (the custom shop and its repairs). */
export const SHOP_LOG_KINDS = [...SHOP_KINDS, "equipment"] as const;
export type ShopLogKind = (typeof SHOP_LOG_KINDS)[number];

/** The shop log's actions: a purchase, a repair, and a sale to the shop. */
export const SHOP_LOG_ACTIONS = ["buy", "repair", "sell"] as const;
export type ShopLogAction = (typeof SHOP_LOG_ACTIONS)[number];

/** The newest lines the DM's shop log keeps per campaign: every write trims the rest. */
export const SHOP_LOG_KEEP = 50;

/** The most of one thing bought (or sold) at once. */
export const SHOP_QUANTITY_MAX = 99;

/** The most of one DM item the custom shop holds in stock. */
export const SHOP_STOCK_MAX = 999;

/** The longest price text the DM writes on a stash item ("10 gp", "1 gp 5 sp"). */
export const SHOP_PRICE_TEXT_MAX = 40;

/** The longest item name a purchase from the custom shop echoes back. */
export const SHOP_DM_NAME_MAX = 200;

/**
 * A DM item's name as a buyDm request echoes it: trimmed and cut to what the
 * request takes. The stash puts no limit on a name, and the server reads the
 * name only to word a refusal, so a long or blank name never blocks a purchase.
 */
export function buyDmName(name: string): string {
  return name.trim().slice(0, SHOP_DM_NAME_MAX).trim();
}

/** The slot a repair names: a body part of the worn armor, or the shield. */
export const SHIELD_SLOT = "shield";

/** A repair slot of the DM's equipment starts with this, then the stash entry's id: it never collides with a body part or the shield. */
export const DM_REPAIR_SLOT_PREFIX = "stash:";

/** The repair slot of the DM's equipment from that stash entry. */
export function dmRepairSlot(stashId: number): string {
  return `${DM_REPAIR_SLOT_PREFIX}${stashId}`;
}

/** The stash entry a repair slot of the DM's equipment names; null for a body part, the shield or anything else. */
export function dmRepairSlotId(slot: string): number | null {
  if (!slot.startsWith(DM_REPAIR_SLOT_PREFIX)) return null;
  const rest = slot.slice(DM_REPAIR_SLOT_PREFIX.length);
  if (!/^[1-9]\d{0,9}$/.test(rest)) return null;
  const id = Number(rest);
  return Number.isSafeInteger(id) ? id : null;
}

/**
 * What a pack row is, for a row the shop put there (or one taken off): the
 * base weapon, armor piece (on that body part) or shield of that name. `hp` is a worn piece's HP
 * when it was taken off damaged; without it the piece is whole.
 */
export const GearRefSchema = z.object({
  kind: z.enum(GEAR_KINDS),
  name: z.string().trim().min(1).max(200),
  /** An armor piece's body part: two pieces may share a name. */
  bodypart: z.string().trim().min(1).max(100).optional(),
  hp: z.number().int().min(0).max(100_000).optional(),
});
export type GearRef = z.infer<typeof GearRefSchema>;

// A price is in the smallest coin (copper). `expected` is the price the page
// showed: the server charges exactly that, or refuses (shopPriceChanged).
const price = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);

export const ShopActionSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("buy"),
      kind: z.enum(SHOP_KINDS),
      /** The item's name; a potion's id. */
      name: z.string().trim().min(1).max(200),
      /** An armor piece's body part, as the catalog lists it (two pieces may share a name). */
      group: z.string().trim().min(1).max(100).optional(),
      quantity: z.number().int().min(1).max(SHOP_QUANTITY_MAX),
      expected: price,
    })
    .strict(),
  z
    .object({
      action: z.literal("sell"),
      /** The pack row sold, by its id (findPackRow). */
      rowId: PackRowIdSchema,
      quantity: z.number().int().min(1).max(SHOP_QUANTITY_MAX),
      /** What the shop pays, as the page showed it. */
      expected: price,
    })
    .strict(),
  z
    .object({
      action: z.literal("buyDm"),
      /** The stash entry of the DM's equipment, as the custom shop listed it. One is bought at a time. */
      stashId: z.number().int().positive().max(2_147_483_647),
      /** Its name as the page showed it (buyDmName): only to name it in an error when the entry is gone. May be empty. */
      name: z.string().trim().max(SHOP_DM_NAME_MAX),
      expected: price,
    })
    .strict(),
  z
    .object({
      /** A d20 roll to talk the price of this visit's purchases down (or, failed, up): once per character and visit. */
      action: z.literal("haggle"),
    })
    .strict(),
  z
    .object({
      action: z.literal("repair"),
      /** Body parts of the worn armor, "shield", and/or the DM's equipment (dmRepairSlot). */
      slots: z.array(z.string().trim().min(1).max(100)).min(1).max(20),
      expected: price,
    })
    .strict(),
]);
export type ShopAction = z.infer<typeof ShopActionSchema>;

/** The longest merchant name the DM writes for a visit. */
export const SHOP_MERCHANT_NAME_MAX = 100;

/**
 * The DM opens a shop of the game's catalog or the custom shop, or closes the
 * shop; rolls the open catalog shop's stock again (a new visit); or renames
 * the visit's merchant (null puts the list's name back).
 */
export const DmShopSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("open"), size: z.enum(SHOP_SIZES) }).strict(),
  z.object({ action: z.literal("close") }).strict(),
  z.object({ action: z.literal("reroll") }).strict(),
  z.object({ action: z.literal("merchant"), name: z.string().trim().min(1).max(SHOP_MERCHANT_NAME_MAX).nullable() }).strict(),
]);
export type DmShop = z.infer<typeof DmShopSchema>;

/**
 * The DM's edit of a stash item's place in the custom shop. Partial: only
 * what is sent changes, so a price edit never writes an old stock back. An
 * empty price clears it.
 */
export const StashShopSchema = z
  .object({
    price: z
      .string()
      .trim()
      .max(SHOP_PRICE_TEXT_MAX)
      .transform((v) => (v === "" ? null : v))
      .nullable()
      .optional(),
    stock: z.number().int().min(0).max(SHOP_STOCK_MAX).optional(),
    included: z.boolean().optional(),
  })
  .strict()
  .refine((v) => v.price !== undefined || v.stock !== undefined || v.included !== undefined, { message: "Send price, stock or included" });
export type StashShopInput = z.infer<typeof StashShopSchema>;

/** A stash item's place in the custom shop: its price as the DM wrote it, how many are left, and whether it is offered. */
export type StashShop = { price: string | null; stock: number; included: boolean };

/** A DM item the custom shop offers: the stash entry, its price text, how many are left, and its content. */
export type ShopDmOffer = { stashId: number; price: string; stock: number; equipment: StashEquipment };

/**
 * A DM item a character holds that has a price in the stash: what its repair
 * is priced from. `hp` is the entry's own HP, when it has one: what a held
 * row without its own HP shows (the sheet's hydrated row), so the page and
 * the server price the same HP.
 */
export type ShopDmSource = { stashId: number; name: string; price: string; maxHp: number | null; hp?: number };

/**
 * One thing an open catalog shop has on its shelf this visit: the catalog's
 * kind, name (a potion's id), list and stats line, the catalog's price when
 * the stock was rolled (`listBase`) and this visit's price (`base`, the
 * day's find included), both in copper and before Worthiness, how many are
 * left, and whether it is the day's find. `catalogBase` is the game data's
 * price now, which the item's floor also counts (stockFloor).
 */
export interface ShopStockOffer {
  kind: ShopKind;
  name: string;
  /** The weapon's category or the armor's body part; the kind for the rest. */
  group: string;
  detail: string;
  listBase: number;
  catalogBase: number;
  base: number;
  stock: number;
  soldOut: boolean;
  deal: boolean;
}

/** The merchant of an open catalog shop: the list's entry, with the DM's name for the visit when there is one. */
export interface ShopMerchant {
  id: string;
  name: string;
  race: string;
  lineEn: string;
  lineSv: string;
}

/**
 * A character's haggle in the current visit, as its owner and the DM see it:
 * the roll without the DC, whether it worked, and the change of the visit's
 * purchase prices in percent (negative is cheaper).
 */
export interface ShopHaggle {
  characterId: number;
  character: string;
  natural: number;
  total: number;
  success: boolean;
  percent: number;
}

/** What a haggle answers: the roll (never the DC) and the percent it puts on the visit's purchases. */
export interface ShopHaggleResult {
  natural: number;
  skill: number;
  bonus: number;
  total: number;
  success: boolean;
  percent: number;
}

/**
 * The shop's state for a page: closed, or open in a size. The custom shop
 * carries the items it offers; `held` carries the caller's priced DM items,
 * for their repair. A catalog shop carries its visit: the stock rolled for
 * it (`stock`, every class's potions: a page filters them by class), its
 * merchant, and the haggles of the visit (the caller's characters; the DM
 * sees every one).
 */
export type ShopState = {
  size: ShopSize | null;
  items?: ShopDmOffer[];
  held?: ShopDmSource[];
  visit?: number;
  stock?: ShopStockOffer[];
  merchant?: ShopMerchant | null;
  haggles?: ShopHaggle[];
};
