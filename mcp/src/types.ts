export interface UserContext {
  userId: string;
  isAdmin: boolean;
  token: string;
}

/**
 * What every tool answers. A type, not an interface: the SDK's result type has
 * an index signature, which only a type alias meets without one of its own.
 */
export type ToolResult = {
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
};

export interface SessionData {
  transport: unknown;
  server: unknown;
  token: string;
  userId: string;
  isAdmin: boolean;
  createdAt: number;
}

export interface EquippedWeapon {
  name: string;
  damage: string;
  bonus: string;
  range: string;
  break: number;
}

export interface EquippedArmor {
  name: string;
  bodypart: string;
  ac: number;
  hp: number;
  maxHp: number;
  disadvantage: string | null;
}

export interface EquippedShield {
  name: string;
  ac: number;
  hp: number;
  maxHp: number;
  damage: string;
  disadvantage: string | null;
}

export interface SpellSlot {
  name: string;
  selected: boolean;
}

export interface Relationship {
  name: string;
  relation?: string;
  notes?: string;
  archived: boolean;
}

export interface QuestItem {
  name: string;
  description?: string;
  sessionName?: string;
  /** The campaign stash entry it came from, when it did. */
  stashId?: number;
}

/** A row of the player's own pack (the app's InventoryItemSchema). */
export interface InventoryItem {
  name: string;
  description?: string;
  quantity?: number;
  /** The row's id (12 hex digits): what a give, a theft or a sale names it by. */
  id?: string;
  /** A free pick: it stays with the character. */
  free?: boolean;
  /** Starting gear from the race and class. */
  starting?: boolean;
}

export interface DmEquipment {
  name: string;
  type?: string;
  /** { stat, value } from the app; older rows may still hold a "+1 Stat" string. */
  bonuses?: unknown[];
  /** For misc equipment: the sort it is worn as (a name from armor.wearSlots). */
  wearSlot?: string;
  stashId?: number;
  [key: string]: unknown;
}

/** A misc DM equipment the character has on (the app's WornItemSchema). */
export interface WornItem {
  name: string;
  stashId?: number;
}
