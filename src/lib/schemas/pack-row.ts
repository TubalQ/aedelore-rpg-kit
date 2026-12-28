import { z } from "zod";

// A pack row's id and the pack's limits, on their own so the character schema and the shop's
// requests (lib/schemas/shop.ts, which the character schema loads) can both
// name it without loading each other.

/**
 * A pack row's id: a handle for one row within one character's pack, so a
 * give, a steal or a sale names the row it means even when the pack changed
 * order meanwhile. 12 lowercase hex characters.
 */
export const PACK_ROW_ID_PATTERN = /^[0-9a-f]{12}$/;
export const PackRowIdSchema = z.string().regex(PACK_ROW_ID_PATTERN);

/** The longest name and description a pack row has, and the most one row holds. */
export const INVENTORY_LIMITS = { name: 200, description: 2000, quantity: 9999 } as const;
